// The search tool ranks the sections of the docs sent as portable-doc search --json ranks the same docs as files.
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

const heading = (text) => ({ type: 'heading', level: 2, text });
const para = (text) => ({ type: 'paragraph', text });
const docs = [
  {
    name: 'install.json',
    doc: { title: 'Install', blocks: [para('Read this first.'), heading('Install on Windows'), para('Run the installer, then open a terminal on Windows and type portable-doc.'), heading('Install on Linux'), para('Use npm to install it.')] },
  },
  { name: 'configure.json', doc: { blocks: [heading('Configure'), para('Set the theme and the output folder in the config file.')] } },
  { name: 'troubleshoot.json', doc: [heading('Troubleshoot'), para('When the install fails on Windows, run it again as an administrator.')] },
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-search-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));

async function cliSearch(query, extra = []) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main(['search', query, ...docs.map((d) => path.join(dir, d.name)), '--json', ...extra], io);
  return JSON.parse(out).map((r) => ({ name: path.basename(r.file), heading: r.heading, anchor: r.anchor, path: r.path, score: r.score, snippet: r.snippet }));
}

const search = async (args) => (await callTool({}, 'search', args)).structuredContent;

test('search comes after split, local, read-only and idempotent, and takes 1 to 20 docs', () => {
  const at = TOOLS.findIndex((t) => t.name === 'split');
  const tool = TOOLS[at + 1];
  assert.equal(tool.name, 'search');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs', 'query']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 1);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 20);
  assert.equal(tool.inputSchema.properties.limit.maximum, 50);
});

test('"install on windows" puts the install section first with its anchor and a snippet holding the words, as search --json orders them', async () => {
  const reply = await callTool({}, 'search', { docs, query: 'install on windows' });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { results } = reply.structuredContent;
  assert.deepEqual(results[0], { ...results[0], name: 'install.json', heading: 'Install on Windows', anchor: 'install-on-windows', path: '/blocks/1' });
  assert.match(results[0].snippet, /\*\*Windows\*\*/);
  assert.ok(results.every((r, i) => i === 0 || r.score <= results[i - 1].score));
  assert.ok(results.some((r) => r.name === 'troubleshoot.json'));
  assert.ok(!results.some((r) => r.name === 'configure.json'));
  assert.deepEqual(results, await cliSearch('install on windows'));
});

test('limit cuts the list as search --limit does', async () => {
  const { results } = await search({ docs, query: 'install windows', limit: 1 });
  assert.equal(results.length, 1);
  assert.deepEqual(results, await cliSearch('install windows', ['--limit', '1']));
});

test('no hit gives results [] and the closest words the docs hold', async () => {
  const reply = await search({ docs, query: 'instal' });
  assert.deepEqual(reply.results, []);
  assert.ok(reply.near.includes('install'), JSON.stringify(reply.near));
  assert.deepEqual(await search({ docs, query: 'zzqx' }), { results: [] });
});

test('a blank query, a stop-word query and bad docs are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'search', { docs, query: '   ' }), invalid(/query must hold a word/));
  await assert.rejects(callTool({}, 'search', { docs, query: 'how to do it' }), invalid(/only common words/));
  await assert.rejects(callTool({}, 'search', { docs: [], query: 'install' }), invalid(/1 to 20/));
  await assert.rejects(callTool({}, 'search', { docs: [{ name: 'a', doc: 'x' }], query: 'install' }), invalid(/docs\[0\]\.doc must be/));
  await assert.rejects(callTool({}, 'search', { docs: [docs[0], docs[0]], query: 'install' }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'search', { docs, query: 'install', limit: 51 }), invalid(/limit must be/));
});
