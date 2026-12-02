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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-search-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const section = (heading, text) => [{ type: 'heading', level: 2, text: heading }, { type: 'paragraph', text }];
const docs = [
  ['install.json', { title: 'Install', blocks: section('Install', 'To install on Windows, run the setup file; on Linux use the package.') }],
  ['configure.json', { blocks: section('Configure', 'Edit the config file after you install the tool.') }],
  ['troubleshoot.json', { blocks: section('Troubleshoot', 'If Windows blocks the app, allow it in the settings.') }],
].map(([file, doc]) => {
  const name = path.join(dir, file);
  fs.writeFileSync(name, JSON.stringify(doc));
  return { name, doc };
});

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const status = await main(['search', '--json', ...args], io);
  return { status, rows: JSON.parse(stdout) };
}
const search = async (args) => (await callTool({}, 'search', args)).structuredContent;

test('search is listed after images, local, read-only and idempotent, and takes 1 to 20 docs', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'images') + 1]?.name, 'search');
  const tool = TOOLS.find((t) => t.name === 'search');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs', 'query']);
  const { docs: d, limit } = tool.inputSchema.properties;
  assert.deepEqual([d.minItems, d.maxItems, limit.default, limit.maximum], [1, 20, 10, 50]);
});

test('install on windows puts the install section first, with its anchor and a snippet holding the words, in the order portable-doc search --json gives', async () => {
  const { results } = await search({ docs, query: 'install on windows' });
  assert.deepEqual(results[0], { ...results[0], name: docs[0].name, heading: 'Install', anchor: 'install', path: '/blocks/0', snippet: 'To **install** on **Windows**, run the setup file; on Linux use the package.' });
  assert.equal(results.length, 3);
  const { status, rows } = await cli(['install on windows', ...docs.map((d) => d.name)]);
  assert.equal(status, 0);
  assert.deepEqual(results, rows.map(({ file, heading, anchor, path: at, score, snippet }) => ({ name: file, heading, anchor, path: at, score, snippet })));
});

test('limit keeps the best sections, as --limit does', async () => {
  const { results } = await search({ docs, query: 'install windows', limit: 1 });
  const { rows } = await cli(['--limit', '1', 'install windows', ...docs.map((d) => d.name)]);
  assert.deepEqual(results.map((r) => [r.name, r.anchor]), rows.map((r) => [r.file, r.anchor]));
  await assert.rejects(callTool({}, 'search', { docs, query: 'install', limit: 51 }), invalid(/limit must be a whole number from 1 to 50/));
});

test('a blank query and a query of only common words are InvalidParams saying so', async () => {
  await assert.rejects(callTool({}, 'search', { docs, query: '   ' }), invalid(/query must hold a word/));
  await assert.rejects(callTool({}, 'search', { docs, query: 'how do i' }), invalid(/only common words/));
});

test('no hit gives results [] and the closest words the docs hold', async () => {
  const reply = await search({ docs, query: 'instal' });
  assert.deepEqual(reply.results, []);
  assert.equal(reply.near[0], 'install');
  assert.deepEqual(await search({ docs, query: 'zebra' }), { results: [] });
});

test('a docs entry that is not { name, doc } is InvalidParams naming its index', async () => {
  await assert.rejects(callTool({}, 'search', { docs: [], query: 'install' }), invalid(/docs must hold 1 to 20 entries, got 0/));
  await assert.rejects(callTool({}, 'search', { docs: [docs[0], { doc: docs[1].doc }], query: 'install' }), invalid(/docs\[1\]\.name must be a non-empty string/));
  await assert.rejects(callTool({}, 'search', { docs: [{ name: 'a', doc: 'nope' }], query: 'install' }), invalid(/docs\[0\]\.doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'search', { docs: [{ ...docs[0], file: 'x' }], query: 'install' }), invalid(/docs\[0\] takes only name and doc/));
});
