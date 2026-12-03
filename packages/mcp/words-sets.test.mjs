// SPDX-License-Identifier: Apache-2.0
// MCP words on a list of { name, doc } gives one word list across the set, each word with its count and its
// first doc and block, equal to portable-doc words --json on a folder holding the same docs under those names;
// known, min and skip_types apply across the set. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const para = (text) => ({ type: 'paragraph', text });

// Given out of name order: the reply follows the names, as a folder's files are sorted.
const docs = [
  { name: 'news.json', doc: [para('The harbour opens at six. Recieve the keys at the office.')] },
  {
    name: 'about.json',
    doc: { title: 'About', blocks: [{ type: 'heading', level: 1, text: 'Harbour office' }, { type: 'section', blocks: [para('The office keeps the keys.')] }] },
  },
  {
    name: 'guide/fuel.json',
    doc: { title: 'Fuel', blocks: [para('Fuel the boat at the harbour dock.'), { type: 'code', language: 'sh', value: 'fuelctl --dock harbour' }] },
  },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-words-sets-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const folder = path.join(tmp, 'notes-set');
for (const d of docs) {
  fs.mkdirSync(path.dirname(path.join(folder, d.name)), { recursive: true });
  fs.writeFileSync(path.join(folder, d.name), JSON.stringify(d.doc));
}
const known = path.join(tmp, 'known.txt');
fs.writeFileSync(known, '# the project dictionary\nharbour\nOffice\n');

/** words --json on the folder with `args`, each row as the tool gives it: first place's file made relative and named name. */
async function cli(args, exit = 0) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['words', folder, ...args, '--json'], io), exit);
  return JSON.parse(out).map(({ word, count, places: [first] }) => ({
    word,
    count,
    first: { name: path.relative(folder, first.file).split(path.sep).join('/'), path: first.path },
  }));
}
const call = async (args) => {
  const reply = await callTool({}, 'words', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('three docs give one word list with counts and first places equal to words --json on the same files', async () => {
  const reply = await call({ docs });
  assert.deepEqual(Object.keys(reply), ['words']);
  assert.deepEqual(reply.words, await cli(['--skip-type', 'code,code-tabs,terminal']));
  const byWord = Object.fromEntries(reply.words.map((w) => [w.word, w]));
  assert.deepEqual(byWord.harbour, { word: 'harbour', count: 3, first: { name: 'about.json', path: '/blocks/0' } });
  assert.deepEqual(byWord.keys, { word: 'keys', count: 2, first: { name: 'about.json', path: '/blocks/1/blocks/0' } });
  assert.deepEqual(byWord.recieve, { word: 'recieve', count: 1, first: { name: 'news.json', path: '/blocks/0' } });
  assert.equal(byWord.fuelctl, undefined, 'code is left out by default');
  assert.deepEqual((await call({ docs, skip_types: [] })).words, await cli([]));
});

test('known leaves listed words out across the set, as --not-in does', async () => {
  const { words } = await call({ docs, known: ['harbour', 'Office'] });
  assert.deepEqual(words, await cli(['--skip-type', 'code', '--not-in', known], 1));
  assert.ok(!words.some((w) => w.word === 'harbour' || w.word === 'office'));
  assert.ok(words.some((w) => w.word === 'recieve'));
});

test('min 2 keeps only words seen at least twice across the set, as --min 2 does', async () => {
  const { words } = await call({ docs, min: 2 });
  assert.deepEqual(words, await cli(['--skip-type', 'code', '--min', '2']));
  assert.ok(words.length > 0 && words.every((w) => w.count >= 2));
  assert.ok(words.some((w) => w.word === 'keys'), 'keys is seen once in each of two docs');
});

test('doc and docs together, neither, or a bad docs list is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'words', { doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'words', {}), invalid(/words needs doc, or docs/));
  await assert.rejects(callTool({}, 'words', { docs: [] }), invalid(/docs must be an array of 1 to 200/));
  await assert.rejects(callTool({}, 'words', { docs: [docs[0], docs[0]] }), invalid(/already the name of an earlier doc/));
  await assert.rejects(callTool({}, 'words', { docs: [{ name: '../x.json', doc: [] }] }), invalid(/relative file name/));
});
