// SPDX-License-Identifier: Apache-2.0
// MCP stats takes docs, a list of { name, doc }, and gives each doc's counts and the totals as
// portable-doc stats --json prints them for the same files, with top the largest, as --top ranks them. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const words = (n) => Array.from({ length: n }, () => 'boat').join(' ');
const paragraph = (n) => ({ type: 'paragraph', content: [{ type: 'text', value: words(n) }] });
const heading = (text) => ({ type: 'heading', level: 2, content: [{ type: 'text', value: text }] });
const link = { type: 'paragraph', content: [{ type: 'text', value: 'tides', marks: [{ type: 'link', href: 'https://example.com/tides' }] }] };
const image = { type: 'image', src: 'https://example.com/dock.png', alt: 'The dock' };

// Sent out of name order: the reply sorts them, as a folder is read.
const docs = [
  { name: 'moorings.json', doc: { title: 'Moorings', blocks: [heading('Berths'), paragraph(40), image] } },
  { name: 'guide.json', doc: { title: 'Guide', blocks: [heading('Setup'), paragraph(299), heading('Notes'), paragraph(9), link] } },
  { name: 'notes.json', doc: [paragraph(12)] },
];

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

/** portable-doc stats --json `flags` on `docs` written as files under their names, in a temp folder. */
async function cliStats(flags = []) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stats-sets-')));
  for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    const names = docs.map((d) => d.name).sort();
    assert.equal(await main(['stats', '--json', '--no-config', ...flags, ...names], io), 0);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return JSON.parse(out);
}

const asNamed = ({ file, ...rest }) => ({ name: file, ...rest });

test('three docs give each doc\'s counts and the totals, as stats --json gives them for the same files', async () => {
  const reply = await callTool({}, 'stats', { docs });
  assert.equal(reply.isError, undefined);
  const got = reply.structuredContent;
  const cli = await cliStats();
  assert.deepEqual(got.docs.map((d) => d.name), ['guide.json', 'moorings.json', 'notes.json']);
  assert.deepEqual(got.docs, cli.docs.map(asNamed));
  assert.deepEqual(got.total, cli.total);
  assert.equal(got.total.docs, 3);
  assert.equal(got.total.words, got.docs.reduce((n, d) => n + d.words, 0));
  assert.equal(got.top, undefined);
  // Each row is what stats gives for that doc alone.
  for (const { name, doc } of docs) assert.deepEqual(got.docs.find((d) => d.name === name), { name, ...(await callTool({}, 'stats', { doc })).structuredContent });
});

test('top 1 keeps the doc with the most words, as stats --top 1 --json does', async () => {
  const got = (await callTool({}, 'stats', { docs, top: 1 })).structuredContent;
  const cli = await cliStats(['--top', '1']);
  assert.deepEqual(got.top.map((d) => d.name), ['guide.json']);
  assert.deepEqual(got.top, cli.top.map(asNamed));
  assert.deepEqual(got.total, cli.total);
  assert.equal(got.docs.length, 3);
  assert.deepEqual((await callTool({}, 'stats', { docs, top: 5 })).structuredContent.top.map((d) => d.name), ['guide.json', 'moorings.json', 'notes.json']);
});

test('budget, sections and readability apply to each doc as for one', async () => {
  const args = { sections: true, readability: true, budget: { docWords: 100, sectionWords: 50 } };
  const got = (await callTool({}, 'stats', { docs, ...args })).structuredContent;
  for (const { name, doc } of docs) assert.deepEqual(got.docs.find((d) => d.name === name), { name, ...(await callTool({}, 'stats', { doc, ...args })).structuredContent });
  const guide = got.docs.find((d) => d.name === 'guide.json');
  assert.deepEqual(guide.over, ['', '/blocks/0']);
  assert.deepEqual(got.docs.find((d) => d.name === 'moorings.json').over, []);
  await assert.rejects(callTool({}, 'stats', { docs, budget: { docWords: 0 } }), invalid(/docWords/));
});

test('doc and docs together, neither, top without docs or a bad entry is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'stats', { doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'stats', {}), invalid(/stats needs doc, or docs/));
  await assert.rejects(callTool({}, 'stats', { doc: docs[0].doc, top: 1 }), invalid(/top goes with docs/));
  for (const top of [0, 1.5, '2']) await assert.rejects(callTool({}, 'stats', { docs, top }), invalid(/top must be a whole number from 1/));
  await assert.rejects(callTool({}, 'stats', { docs: [] }), invalid(/docs must be an array of 1 to 200/));
  await assert.rejects(callTool({}, 'stats', { docs: [docs[0], docs[0]] }), invalid(/already the name of an earlier doc/));
  await assert.rejects(callTool({}, 'stats', { docs: [{ name: '../x.json', doc: docs[0].doc }] }), invalid(/relative file name/));
  await assert.rejects(callTool({}, 'stats', { docs: [{ name: 'x.json', doc: 'nope' }] }), invalid(/docs\[0\]\.doc must be/));
});
