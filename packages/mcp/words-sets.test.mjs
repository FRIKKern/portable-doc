// MCP words on a list of { name, doc } gives one word list across the set, equal to portable-doc words <folder>
// --json on the same docs written as files under those names. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const para = (text) => ({ type: 'paragraph', text });
const docs = [
  { name: 'tides.json', doc: { title: 'Tides', blocks: [{ type: 'heading', level: 1, text: 'Tides' }, para('The tide turns twice a day at the harbour.')] } },
  { name: 'guide/berths.json', doc: { blocks: [para('Book a berth before you recieve the keys.'), { type: 'code', language: 'sh', value: 'harbourctl book' }] } },
  { name: 'fuel.json', doc: [para('The fuel dock by the harbour opens at six.'), { type: 'list', items: ['Pay at the harbour office'] }] },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-words-sets-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
for (const { name, doc } of docs) {
  fs.mkdirSync(path.dirname(path.join(tmp, name)), { recursive: true });
  fs.writeFileSync(path.join(tmp, name), JSON.stringify(doc));
}

const call = (args) => callTool({}, 'words', args).then((r) => r.structuredContent);

/** portable-doc words <folder> --json with `flags`, each row as the tool gives it: first place named relative to the folder. */
async function cli(flags) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  await main(['words', tmp, '--json', ...flags], io);
  return JSON.parse(out).map(({ word, count, places: [p] }) => ({ word, count, first: { name: path.relative(tmp, p.file).split(path.sep).join('/'), path: p.path } }));
}

test('words on docs gives one list with counts and first places, as words --json on the same files', async () => {
  const { words, more } = await call({ docs });
  assert.equal(more, undefined);
  assert.deepEqual(words.find((w) => w.word === 'harbour'), { word: 'harbour', count: 3, first: { name: 'fuel.json', path: '/blocks/0' } });
  assert.deepEqual(words.find((w) => w.word === 'recieve'), { word: 'recieve', count: 1, first: { name: 'guide/berths.json', path: '/blocks/0' } });
  assert.ok(!words.some((w) => w.word === 'harbourctl'), 'code is left out by default');
  assert.deepEqual(words, await cli(['--skip-type', 'code,code-tabs,terminal']));
  assert.deepEqual((await call({ docs, skip_types: [] })).words, await cli([]));
});

test('known leaves listed words out across the set', async () => {
  const { words } = await call({ docs, known: ['The', ' harbour '] });
  assert.ok(!words.some((w) => w.word === 'the' || w.word === 'harbour'));
  assert.ok(words.some((w) => w.word === 'recieve'));
});

test('min 2 keeps only words repeated across the set', async () => {
  const { words } = await call({ docs, min: 2 });
  assert.ok(words.length && words.every((w) => w.count >= 2));
  assert.ok(words.some((w) => w.word === 'harbour'), 'a word seen once in each doc is kept');
  assert.deepEqual(words, await cli(['--skip-type', 'code,code-tabs,terminal', '--min', '2']));
});

test('doc and docs together, neither, a name given twice or a bad name is InvalidParams', async () => {
  const invalid = (pattern) => (e) => (assert.equal(e.code, ErrorCode.InvalidParams, e.message), assert.match(e.message, pattern), true);
  await assert.rejects(call({ doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(call({}), invalid(/needs doc, or docs/));
  await assert.rejects(call({ docs: [docs[0], docs[0]] }), invalid(/already the name of an earlier doc/));
  await assert.rejects(call({ docs: [{ name: '../up.json', doc: docs[0].doc }] }), invalid(/relative \.json path/));
  await assert.rejects(call({ docs: [] }), invalid(/1 to 200/));
});
