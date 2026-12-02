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
const paragraph = (text) => ({ type: 'paragraph', text });
const DOCS = {
  'install.json': {
    title: 'Install',
    blocks: [
      paragraph('A short tour of the tools.'),
      heading('Install on Windows'),
      paragraph('Run the setup file to install it on Windows, then open a new terminal.'),
      heading('Install on Linux'),
      paragraph('Use the package manager to install it.'),
    ],
  },
  'configure.json': [heading('Configure'), paragraph('Set the port in the config file before you install plugins.')],
  'troubleshoot.json': [heading('Troubleshoot'), paragraph('If Windows blocks the app, allow it in the firewall settings.')],
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-search-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const docs = Object.entries(DOCS).map(([file, doc]) => {
  const name = path.join(dir, file);
  fs.writeFileSync(name, JSON.stringify(doc));
  return { name, doc };
});

/** What portable-doc search --json prints for the same docs as files, as the tool's rows. */
async function cli(query, ...flags) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main(['search', query, ...docs.map((d) => d.name), '--json', ...flags], io);
  return JSON.parse(stdout).map(({ file, heading, anchor, path: at, score, snippet }) => ({ name: file, heading, anchor, path: at, score, snippet }));
}

test('search is listed after images, local, read-only and idempotent, and takes docs, query and limit', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'images') + 1]?.name, 'search');
  const tool = TOOLS.find((t) => t.name === 'search');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs', 'query']);
  assert.equal(tool.inputSchema.properties.docs.minItems, 1);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 20);
  assert.equal(tool.inputSchema.properties.limit.maximum, 50);
});

test('"install on windows" puts the install section first, with its anchor and a snippet holding the words, in the order search --json gives', async () => {
  const reply = await callTool({}, 'search', { docs, query: 'install on windows' });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { results } = reply.structuredContent;
  const { name, heading: title, anchor, path: at, snippet } = results[0];
  assert.deepEqual({ name, title, anchor, at }, { name: docs[0].name, title: 'Install on Windows', anchor: 'install-on-windows', at: '/blocks/1' });
  assert.match(snippet, /\*\*install\*\* it on \*\*Windows\*\*/);
  assert.ok(results.every((r, i) => i === 0 || r.score <= results[i - 1].score));
  assert.deepEqual(results, await cli('install on windows'));
  // The anchor is one get takes.
  const got = await callTool({}, 'get', { doc: docs[0].doc, key: `#${results[0].anchor}` });
  assert.equal(got.structuredContent.path, '/blocks/1');
});

test('limit caps the results as --limit does', async () => {
  const { results } = (await callTool({}, 'search', { docs, query: 'install windows', limit: 2 })).structuredContent;
  assert.equal(results.length, 2);
  assert.deepEqual(results, await cli('install windows', '--limit', '2'));
});

test('no hit gives results [] and, as find does, the closest words the docs hold', async () => {
  assert.deepEqual((await callTool({}, 'search', { docs, query: 'firewal' })).structuredContent, { results: [], near: ['firewall'] });
  assert.deepEqual((await callTool({}, 'search', { docs, query: 'xylophone' })).structuredContent, { results: [] });
});

test('a blank query and a stop-word query are InvalidParams saying so', async () => {
  await assert.rejects(callTool({}, 'search', { docs, query: '   ' }), invalid(/query must hold a word, not only whitespace/));
  await assert.rejects(callTool({}, 'search', { docs, query: 'how to the' }), invalid(/only common words/));
});

test('docs outside 1 to 20, an entry that is not { name, doc } and a bad limit are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'search', { docs: [], query: 'install' }), invalid(/docs must hold 1 to 20 docs, got 0/));
  await assert.rejects(callTool({}, 'search', { docs: Array(21).fill(docs[1]), query: 'install' }), invalid(/got 21/));
  await assert.rejects(callTool({}, 'search', { docs: [{ name: 'a', doc: 'x' }], query: 'install' }), invalid(/docs\[0\]\.doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'search', { docs: [{ doc: [] }], query: 'install' }), invalid(/docs\[0\]\.name must be a non-empty string/));
  await assert.rejects(callTool({}, 'search', { docs: [{ name: 'a', doc: [], extra: 1 }], query: 'install' }), invalid(/docs\[0\] takes no key "extra"/));
  for (const limit of [0, 51, 1.5, '3']) await assert.rejects(callTool({}, 'search', { docs, query: 'install', limit }), invalid(/limit must be a whole number from 1 to 50/));
});
