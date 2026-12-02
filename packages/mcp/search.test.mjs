import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const docs = [
  {
    name: 'install.json',
    doc: {
      title: 'Getting started',
      blocks: [
        { type: 'paragraph', text: 'A short tour of the tools.' },
        { type: 'heading', level: 2, text: 'Install' },
        { type: 'paragraph', text: 'On Windows, install with winget: winget install portable-doc.' },
      ],
    },
  },
  {
    name: 'configure.json',
    doc: [
      { type: 'heading', level: 2, text: 'Configure' },
      { type: 'paragraph', text: 'Set the folder in the config file. On Windows it lives under AppData.' },
    ],
  },
  {
    name: 'troubleshoot.json',
    doc: {
      blocks: [
        { type: 'heading', level: 2, text: 'Troubleshoot' },
        { type: 'paragraph', text: 'If the install stops halfway, run it again from a fresh terminal.' },
      ],
    },
  },
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-search-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const status = await main(args, io);
  return { status, stdout };
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('search is listed after split, local, read-only and idempotent, and takes 1 to 20 docs', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'split') + 1]?.name, 'search');
  const tool = TOOLS.find((t) => t.name === 'search');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs', 'query']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 1);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 20);
  assert.equal(tool.inputSchema.properties.limit.maximum, 50);
});

test('install on windows puts the install section first, with its anchor and a snippet holding the words, as search --json orders the files', async () => {
  const reply = await callTool({}, 'search', { docs, query: 'install on windows' });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { results } = reply.structuredContent;
  assert.deepEqual({ ...results[0], score: typeof results[0].score }, {
    name: 'install.json',
    heading: 'Install',
    anchor: 'install',
    path: '/blocks/1',
    score: 'number',
    snippet: 'On **Windows**, **install** with winget: winget **install** portable-doc.',
  });
  // The same docs written as files: the same order, anchors, paths, scores and snippets.
  const files = docs.map(({ name }) => path.join(dir, name));
  const r = await cli(['search', '--json', 'install on windows', ...files]);
  assert.equal(r.status, 0);
  const rows = JSON.parse(r.stdout).map(({ file, heading, anchor, path: at, score, snippet }) => ({ name: path.basename(file), heading, anchor, path: at, score, snippet }));
  assert.deepEqual(results, rows);
  assert.deepEqual(results.map((x) => x.name), ['install.json', 'troubleshoot.json', 'configure.json']);
  // The anchor is what get takes.
  const got = await callTool({}, 'get', { doc: docs[0].doc, key: `#${results[0].anchor}` });
  assert.equal(got.structuredContent.path, results[0].path);
});

test('limit caps the results, and a limit outside 1 to 50 is InvalidParams', async () => {
  const { results } = (await callTool({}, 'search', { docs, query: 'install windows', limit: 1 })).structuredContent;
  assert.equal(results.length, 1);
  assert.equal(results[0].anchor, 'install');
  for (const limit of [0, 51, 2.5, '3']) await assert.rejects(callTool({}, 'search', { docs, query: 'install', limit }), invalid(/limit must be a whole number from 1 to 50/));
});

test('a blank query and a query of only stop words are InvalidParams saying so', async () => {
  await assert.rejects(callTool({}, 'search', { docs, query: '   ' }), invalid(/query must hold a word/));
  await assert.rejects(callTool({}, 'search', { docs, query: 'how to do the' }), invalid(/only common words/));
  const r = await cli(['search', '--json', 'how to do the', path.join(dir, 'install.json')]);
  assert.equal(r.status, 2);
});

test('no hit gives results [] and the closest words the docs hold', async () => {
  const reply = (await callTool({}, 'search', { docs, query: 'instal' })).structuredContent;
  assert.deepEqual(reply.results, []);
  assert.ok(reply.near.includes('install'), JSON.stringify(reply.near));
  assert.deepEqual((await callTool({}, 'search', { docs, query: 'zzqx' })).structuredContent, { results: [] });
});

test('docs that are not 1 to 20 { name, doc } entries are InvalidParams naming the index', async () => {
  await assert.rejects(callTool({}, 'search', { docs: [], query: 'install' }), invalid(/1 to 20/));
  await assert.rejects(callTool({}, 'search', { docs: Array(21).fill(docs[0]), query: 'install' }), invalid(/1 to 20/));
  await assert.rejects(callTool({}, 'search', { docs: [docs[0], { name: '', doc: [] }], query: 'install' }), invalid(/docs\[1\]\.name/));
  await assert.rejects(callTool({}, 'search', { docs: [{ name: 'a', doc: 'nope' }], query: 'install' }), invalid(/docs\[0\]\.doc must be/));
  await assert.rejects(callTool({}, 'search', { docs: [{ name: 'a', doc: [], extra: 1 }], query: 'install' }), invalid(/docs\[0\] takes no key "extra"/));
});
