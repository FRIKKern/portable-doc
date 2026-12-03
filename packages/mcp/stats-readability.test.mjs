// The stats tool with readability: true gives the numbers portable-doc stats --readability prints, per doc and per section.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool, TOOLS } from './tools.js';

const para = (text) => ({ type: 'paragraph', text });
const doc = {
  blocks: [
    para('The cat sat on the mat. The dog ran to the park.'),
    { type: 'heading', level: 2, id: 'tides', text: 'Tides' },
    para('Readability matters for every writer. Short sentences help the reader and the harbour master alike.'),
    { type: 'code', language: 'sh', value: 'echo one. echo two. echo three.' },
  ],
};

// portable-doc stats --json --sections --readability on `d`, as the CLI prints it for one doc.
async function cli(d) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-stats-readability-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(d));
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['stats', file, '--json', '--sections', '--readability'], io), 0);
  const out = JSON.parse(stdout);
  return Array.isArray(out) ? out[0] : out.docs?.[0] ?? out;
}

// The CLI's readability in the tool's shape.
const shaped = (r) => ({ sentences: r.sentences, averageWords: r.averageWords, longest: { words: r.longestWords, path: r.longestPath }, score: r.score, scale: r.measure.toLowerCase() });

test('stats takes readability, a boolean defaulting to false', () => {
  const tool = TOOLS.find((t) => t.name === 'stats');
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'docs', 'top', 'sections', 'readability', 'budget']);
  assert.deepEqual(tool.inputSchema.properties.readability.type, 'boolean');
  assert.match(tool.description, /readability: true/);
});

test('an English doc gets the Flesch score the CLI gives, on the doc and on each section', async () => {
  const reply = await callTool({}, 'stats', { doc, sections: true, readability: true });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  const want = await cli(doc);
  assert.deepEqual(out.readability, shaped(want.readability));
  assert.equal(out.readability.scale, 'flesch');
  assert.equal(typeof out.readability.score, 'number');
  assert.equal(out.readability.longest.path, '/blocks/2');
  assert.equal(out.sections.length, 2);
  out.sections.forEach((s, i) => assert.deepEqual(s.readability, shaped(want.sections[i].readability)));
  // Each section is scored on its own prose: the intro's two short sentences, the Tides section's two.
  assert.deepEqual(out.sections.map((s) => [s.readability.sentences, s.readability.longest.path]), [[2, '/blocks/0'], [2, '/blocks/2']]);
  assert.notEqual(out.sections[0].readability.score, out.sections[1].readability.score);
});

test('a meta.lang nb doc gets LIX', async () => {
  const nb = { meta: { lang: 'nb' }, blocks: [para('Havnefogden åpner havna. Vi seiler i morgen tidlig.')] };
  const out = (await callTool({}, 'stats', { doc: nb, readability: true })).structuredContent;
  assert.deepEqual(out.readability, { sentences: 2, averageWords: 4, longest: { words: 5, path: '/blocks/0' }, score: 16.5, scale: 'lix' });
  assert.deepEqual(out.readability, shaped((await cli(nb)).readability));
});

test('without readability the reply is as before, and a doc with no prose scores null', async () => {
  const plain = (await callTool({}, 'stats', { doc, sections: true })).structuredContent;
  assert.equal(plain.readability, undefined);
  assert.ok(plain.sections.every((s) => !Object.hasOwn(s, 'readability')));
  const { readability, sections, ...counts } = (await callTool({}, 'stats', { doc, readability: true })).structuredContent;
  assert.equal(sections, undefined);
  assert.ok(readability);
  assert.deepEqual(counts, (await callTool({}, 'stats', { doc })).structuredContent);
  const code = (await callTool({}, 'stats', { doc: [doc.blocks[3]], readability: true })).structuredContent;
  assert.deepEqual(code.readability, { sentences: 0, averageWords: 0, longest: { words: 0, path: null }, score: null, scale: 'flesch' });
});

test('a readability that is not true or false is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'stats', { doc, readability: 'yes' }), (e) => e.code === ErrorCode.InvalidParams && /readability must be true or false/.test(e.message));
});
