// SPDX-License-Identifier: Apache-2.0
// MCP words takes docs, a list of { name, doc }, and gives one word list across them with each word's
// count and first doc and block, as portable-doc words --json prints it for the same files. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });

// Sent out of name order: the reply reads them in name order, as a folder is read.
const docs = [
  { name: 'moorings.json', doc: { title: 'Moorings', blocks: [heading('Berths'), para('Each berth has water and power.'), { type: 'code', language: 'sh', value: 'harbourctl berths' }] } },
  { name: 'guide.json', doc: { title: 'Guide', blocks: [heading('Harbour guide'), para('Book a berth before you sail into the harbour.')] } },
  { name: 'notes.json', doc: [para('Recieve the keys at the harbour office; the office shuts at noon.')] },
];

const call = (args) => callTool({}, 'words', args).then((r) => r.structuredContent);
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

/** portable-doc words --json `flags` on `docs` written as files under their names, in a temp folder. */
async function cliWords(flags = []) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'words-sets-')));
  for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    const names = docs.map((d) => d.name).sort();
    assert.equal(await main(['words', '--json', '--skip-type', 'code,code-tabs,terminal', ...flags, ...names], io), 0);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return JSON.parse(out).map((r) => ({ word: r.word, count: r.count, first: { name: r.places[0].file, path: r.places[0].path } }));
}

test('three docs give one word list with counts and first places, as words --json gives it for the same files', async () => {
  const { words, more } = await call({ docs });
  assert.equal(more, undefined);
  assert.deepEqual(words, await cliWords(), 'the same list as portable-doc words --json');
  assert.deepEqual(words.find((w) => w.word === 'harbour'), { word: 'harbour', count: 3, first: { name: 'guide.json', path: '/blocks/0' } });
  assert.deepEqual(words.find((w) => w.word === 'berth'), { word: 'berth', count: 2, first: { name: 'guide.json', path: '/blocks/1' } });
  assert.deepEqual(words.find((w) => w.word === 'recieve'), { word: 'recieve', count: 1, first: { name: 'notes.json', path: '/blocks/0' } });
  assert.ok(!words.some((w) => w.word === 'harbourctl'), 'code is left out by default');
  assert.ok((await call({ docs, skip_types: [] })).words.some((w) => w.word === 'harbourctl'), 'skip_types [] keeps code');
});

test('known leaves listed words out across the set, and min 2 keeps repeated words', async () => {
  const { words } = await call({ docs, known: ['Harbour', ' the ', 'OFFICE'] });
  for (const w of ['harbour', 'the', 'office']) assert.ok(!words.some((r) => r.word === w), w);
  assert.ok(words.some((r) => r.word === 'recieve'));

  const often = (await call({ docs, min: 2 })).words;
  assert.deepEqual(often, (await cliWords(['--min', '2'])));
  assert.ok(often.length > 0 && often.every((r) => r.count >= 2));
  assert.ok(often.some((r) => r.word === 'berth'), 'berth is seen in two docs');
  assert.ok(!often.some((r) => r.word === 'recieve'));
});

test('doc and docs together, neither, and a bad docs list are InvalidParams', async () => {
  await assert.rejects(call({ doc: docs[1].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(call({}), invalid(/words needs doc, or docs/));
  await assert.rejects(call({ docs: [] }), invalid(/docs must be an array of 1 to 200/));
  await assert.rejects(call({ docs: [docs[0], docs[0]] }), invalid(/already the name of an earlier doc/));
  await assert.rejects(call({ docs: [{ name: '../guide.json', doc: docs[1].doc }] }), invalid(/relative file name/));
});
