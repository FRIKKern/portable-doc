// SPDX-License-Identifier: Apache-2.0
// MCP words on a list of { name, doc } gives the one word list portable-doc words --json prints for a folder
// holding the same docs under those names: each word's count across the set and its first doc and block.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';
import { MAX_WORDS } from './tools/words.js';

const para = (text) => ({ type: 'paragraph', text });
const harbour = {
  title: 'Harbour',
  blocks: [{ type: 'heading', level: 1, text: 'Harbour guide' }, para('Book a berth in the harbour.'), { type: 'code', language: 'sh', value: 'npm install harbourctl' }],
};
const tides = {
  title: 'Tides',
  blocks: [
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'list', items: [{ text: 'Check the tide', children: [{ type: 'list', items: ['Recieve the berth keys'] }] }] },
  ],
};
const dock = [para('The dock has water. The harbour master keeps the keys.')];

// Given out of name order: the first places follow the names, as a folder's files are sorted.
const docs = [
  { name: 'guide/tides.json', doc: tides },
  { name: 'harbour.json', doc: harbour },
  { name: 'guide/dock.json', doc: dock },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-words-sets-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const folder = path.join(tmp, 'set');
for (const d of docs) {
  fs.mkdirSync(path.dirname(path.join(folder, d.name)), { recursive: true });
  fs.writeFileSync(path.join(folder, d.name), JSON.stringify(d.doc));
}
const KNOWN = path.join(tmp, 'known.txt');
fs.writeFileSync(KNOWN, '# project words\nThe\n harbour \n');

/** words --json on the folder, code skipped as the tool skips it by default, each row as the tool gives it. */
async function cli(flags = [], status = 0) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['words', folder, '--json', '--skip-type', 'code,code-tabs,terminal'].concat(flags), io), status);
  const name = (file) => path.relative(folder, file).split(path.sep).join('/');
  return JSON.parse(out).map((r) => ({ word: r.word, count: r.count, first: { name: name(r.places[0].file), path: r.places[0].path } }));
}
async function call(args) {
  const reply = await callTool({}, 'words', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent;
}
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('docs gives one word list with counts and first places across the set, as words --json gives for the folder', async () => {
  const { words, more } = await call({ docs });
  assert.equal(more, undefined);
  assert.deepEqual(words, await cli());
  const row = (w) => words.find((r) => r.word === w);
  assert.deepEqual(row('the'), { word: 'the', count: 6, first: { name: 'guide/dock.json', path: '/blocks/0' } });
  assert.deepEqual(row('harbour'), { word: 'harbour', count: 3, first: { name: 'guide/dock.json', path: '/blocks/0' } });
  assert.deepEqual(row('recieve'), { word: 'recieve', count: 1, first: { name: 'guide/tides.json', path: '/blocks/1/items/0/children/0' } });
  assert.deepEqual(row('guide'), { word: 'guide', count: 1, first: { name: 'harbour.json', path: '/blocks/0' } });
  assert.equal(row('harbourctl'), undefined, 'code is left out by default');
  assert.deepEqual((await call({ docs, skip_types: [] })).words.find((r) => r.word === 'harbourctl'), { word: 'harbourctl', count: 1, first: { name: 'harbour.json', path: '/blocks/2' } });
});

test('known leaves listed words out and min 2 keeps the repeated words, across the set, as --not-in and --min', async () => {
  const { words } = await call({ docs, known: ['The', ' harbour '] });
  assert.deepEqual(words, await cli(['--not-in', KNOWN], 1));
  assert.ok(!words.some((r) => r.word === 'the' || r.word === 'harbour'));
  assert.ok(words.some((r) => r.word === 'recieve'));

  const often = (await call({ docs, min: 2 })).words;
  assert.deepEqual(often, await cli(['--min', '2']));
  assert.deepEqual(often.map((r) => [r.word, r.count]), [['the', 6], ['harbour', 3], ['berth', 2], ['keys', 2]]);
});

test(`at most ${MAX_WORDS} words across the set, more counting the rest`, async () => {
  const half = (from) => [para(Array.from({ length: 1100 }, (_, i) => `w${from + i}`).join(' '))];
  const { words, more } = await call({ docs: [{ name: 'a.json', doc: half(0) }, { name: 'b.json', doc: half(1100) }] });
  assert.equal(words.length, MAX_WORDS);
  assert.equal(more, 2200 - MAX_WORDS);
  assert.ok(words.some((r) => r.first.name === 'b.json'), 'the second doc counts toward the cap');
});

test('doc and docs together, neither, a bad entry, a name twice or over 200 docs is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'words', { doc: harbour, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'words', {}), invalid(/words needs doc, or docs/));
  await assert.rejects(callTool({}, 'words', { docs: [] }), invalid(/docs must be an array of 1 to 200/));
  await assert.rejects(callTool({}, 'words', { docs: [harbour] }), invalid(/docs\[0\] takes no key "title"/));
  await assert.rejects(callTool({}, 'words', { docs: [{ name: '../up.json', doc: harbour }] }), invalid(/docs\[0\]\.name must be a relative file name/));
  await assert.rejects(callTool({}, 'words', { docs: [{ name: 'a.json', doc: harbour }, { name: 'a.json', doc: tides }] }), invalid(/docs\[1\]\.name "a\.json" is already the name/));
  await assert.rejects(callTool({}, 'words', { docs: [{ name: 'a.json', doc: 'not a doc' }] }), invalid(/docs\[0\]\.doc/));
  await assert.rejects(callTool({}, 'words', { docs, min: 0 }), invalid(/min must be a whole number from 1/));
  const many = Array.from({ length: 201 }, (_, i) => ({ name: `n${i}.json`, doc: dock }));
  await assert.rejects(callTool({}, 'words', { docs: many }), invalid(/docs must be an array of 1 to 200/));
});
