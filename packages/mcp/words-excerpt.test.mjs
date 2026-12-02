// The words and excerpt tools give what portable-doc words --json and excerpt --json print for the same doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const text = (value) => ({ type: 'text', value });
// A misspelled word in a list inside a callout's body, code words in a code block and a terminal.
const doc = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Welcome' },
    { type: 'paragraph', text: 'The harbour opens at dawn and every boat may dock at the harbour for one night before it sails on to the next town along the coast.' },
    { type: 'callout', slots: { body: [{ type: 'list', items: [[text('Bring a rope')], [text('Boats recieve a berth')]] }] } },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Fetch the harbour map from the office, then open it on a phone or a laptop.' },
    { type: 'code', code: 'npm install harbourmap' },
    { type: 'section', blocks: [{ type: 'terminal', blocks: [{ type: 'paragraph', text: 'npx harbourmap serve' }] }] },
  ],
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-words-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, 'guide.json');
fs.writeFileSync(file, JSON.stringify(doc));

async function cli(args) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main([...args, file, '--json'], io);
  return JSON.parse(out);
}

const call = async (name, args) => (await callTool({}, name, args)).structuredContent;

test('words and excerpt come after search, local, read-only and idempotent', () => {
  const at = TOOLS.findIndex((t) => t.name === 'search');
  assert.deepEqual(TOOLS.slice(at + 1, at + 3).map((t) => t.name), ['words', 'excerpt']);
  for (const tool of TOOLS.slice(at + 1, at + 3)) {
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    assert.deepEqual(tool.inputSchema.required, ['doc']);
  }
});

test('words gives the misspelled word in the nested list once, with the list\'s pointer, as words --json lists it', async () => {
  const reply = await callTool({}, 'words', { doc });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { words } = reply.structuredContent;
  assert.deepEqual(words.find((w) => w.word === 'recieve'), { word: 'recieve', count: 1, path: '/blocks/2/slots/body/0' });
  assert.deepEqual(words, (await cli(['words'])).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path })));
  assert.ok(words.some((w) => w.word === 'harbourmap'), 'code words are in with no skip_types');
});

test('skip_types leaves code and terminal words out, known leaves those words out, min hides rare words, each as the CLI flag does', async () => {
  const { words } = await call('words', { doc, skip_types: ['code', 'terminal'], known: ['Harbour', 'the'] });
  assert.ok(!words.some((w) => ['harbourmap', 'npm', 'npx', 'serve'].includes(w.word)));
  assert.ok(!words.some((w) => w.word === 'harbour' || w.word === 'the'));
  assert.deepEqual(words.find((w) => w.word === 'recieve'), { word: 'recieve', count: 1, path: '/blocks/2/slots/body/0' });
  const cliRows = (await cli(['words', '--skip-type', 'code,terminal'])).filter((r) => r.word !== 'harbour' && r.word !== 'the');
  assert.deepEqual(words, cliRows.map((r) => ({ word: r.word, count: r.count, path: r.places[0].path })));
  const { words: often } = await call('words', { doc, min: 3 });
  assert.deepEqual(often, (await cli(['words', '--min', '3'])).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path })));
  assert.ok(often.every((w) => w.count >= 3) && often.length > 0);
});

test('words refuses an unknown type, naming it, and a bad min', async () => {
  await assert.rejects(callTool({}, 'words', { doc, skip_types: ['kode'] }), invalid(/skip_types: unknown block type "kode"; Did you mean code\?/));
  await assert.rejects(callTool({}, 'words', { doc, min: 0 }), invalid(/min must be a whole number from 1, not 0/));
  await assert.rejects(callTool({}, 'words', { doc, min: 1.5 }), invalid(/min must be a whole number/));
  await assert.rejects(callTool({}, 'words', { doc, known: 'harbour' }), invalid(/known must be an array/));
});

test('excerpt with words 12, with chars 60 and with section #install equals excerpt --json', async () => {
  for (const [args, flags] of [
    [{}, []],
    [{ words: 12 }, ['--words', '12']],
    [{ chars: 60 }, ['--chars', '60']],
    [{ section: '#install' }, ['--section', '#install']],
    [{ words: 5, section: 'install' }, ['--words', '5', '--section', 'install']],
  ]) {
    const reply = await callTool({}, 'excerpt', { doc, ...args });
    assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
    const [row] = await cli(['excerpt', ...flags]);
    assert.deepEqual(reply.structuredContent, { excerpt: row.excerpt }, JSON.stringify(args));
  }
  assert.equal((await call('excerpt', { doc, words: 12 })).excerpt.split(' ').length, 12);
  assert.match((await call('excerpt', { doc, section: '#install' })).excerpt, /^Fetch the harbour map/);
});

test('excerpt refuses a length out of range and a section the doc has not, naming them', async () => {
  await assert.rejects(callTool({}, 'excerpt', { doc, words: 0 }), invalid(/words must be a whole number from 1 to 500, not 0/));
  await assert.rejects(callTool({}, 'excerpt', { doc, chars: 5 }), invalid(/chars must be a whole number from 20 to 1000, not 5/));
  await assert.rejects(callTool({}, 'excerpt', { doc, words: '12' }), invalid(/words must be a whole number/));
  await assert.rejects(callTool({}, 'excerpt', { doc, section: '#instal' }), invalid(/no section "#instal", did you mean "install"\?/));
});
