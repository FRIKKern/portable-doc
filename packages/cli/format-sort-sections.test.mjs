// SPDX-License-Identifier: Apache-2.0
// format --sort-sections <n>: within each parent section, the sections at level n go in order by their
// heading's words in the doc's meta.lang, each with every block under it; ids and anchors unchanged.
// --check exits 1 on an unsorted doc, meta.sortSections sorts with no flag, and MCP format matches.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { sortSections } from './format-sections.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-sort-sections-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const laid = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const put = (name, doc) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, laid(doc));
  return file;
};
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const h = (id, level, text, extra = {}) => ({ type: 'heading', id, level, text, ...extra });
const p = (id, text) => ({ type: 'paragraph', id, text });

// An intro, then ## Zebra, ## apple (with a ### under it), ## Mango (with an anchor).
const glossary = () => ({
  title: 'Glossary',
  blocks: [
    p('intro', 'Words used on the harbour.'),
    h('zebra', 2, 'Zebra'),
    p('zebra-p', 'A striped crossing.'),
    h('apple', 2, 'apple'),
    p('apple-p', 'A fruit.'),
    h('apple-sub', 3, 'Kinds'),
    p('apple-sub-p', 'Red and green.'),
    h('mango', 2, 'Mango', { anchor: 'mango-term' }),
    p('mango-p', 'A sweet fruit.'),
  ],
});
const SORTED = ['intro', 'apple', 'apple-p', 'apple-sub', 'apple-sub-p', 'mango', 'mango-p', 'zebra', 'zebra-p'];
const ids = (doc) => (doc.blocks ?? doc).map((b) => b.id);

test('sorts ## Zebra, ## apple, ## Mango to apple, Mango, Zebra, subsections along, intro first, blocks unchanged', () => {
  const doc = glossary();
  const before = new Map(doc.blocks.map((b) => [b.id, JSON.stringify(b)]));
  const moved = sortSections(doc, 2);
  assert.deepEqual(ids(doc), SORTED);
  for (const b of doc.blocks) assert.equal(JSON.stringify(b), before.get(b.id), `${b.id} is moved, never changed`);
  assert.equal(doc.blocks.find((b) => b.id === 'mango').anchor, 'mango-term');
  assert.deepEqual(moved, [
    { from: '/blocks/3', to: '/blocks/1', text: 'apple' },
    { from: '/blocks/7', to: '/blocks/5', text: 'Mango' },
    { from: '/blocks/1', to: '/blocks/7', text: 'Zebra' },
  ]);
  assert.deepEqual(sortSections(doc, 2), [], 'a sorted doc stays as it is');
});

test('sorts within each parent section: an h1 stays where it is, numbers compare by value', () => {
  const doc = { blocks: [h('a', 1, 'Part A'), h('a10', 2, 'Step 10'), h('a2', 2, 'Step 2'), h('b', 1, 'Part B'), p('b-p', 'Intro.'), h('b2', 2, 'Beta'), h('b1', 2, 'Alpha')] };
  sortSections(doc, 2);
  assert.deepEqual(ids(doc), ['a', 'a2', 'a10', 'b', 'b-p', 'b1', 'b2']);
});

test('nb collation puts æ, ø and å after z; en keeps them by their base letter', () => {
  const blocks = () => ['Å', 'Ø', 'Z', 'Æ', 'A'].map((t, i) => h(`t${i}`, 2, t));
  const texts = (doc) => doc.blocks.map((b) => b.text);
  const nb = { meta: { lang: 'nb' }, blocks: blocks() };
  sortSections(nb, 2);
  assert.deepEqual(texts(nb), ['A', 'Z', 'Æ', 'Ø', 'Å']);
  const en = { meta: { lang: 'en' }, blocks: blocks() };
  sortSections(en, 2);
  assert.equal(texts(en).at(-1), 'Z');
});

test('--check names the unsorted doc and exits 1; --write sorts it, ids kept; --check then exits 0', async () => {
  const file = put('glossary.json', glossary());
  const check = await call(['format', file, '--check', '--sort-sections', '2']);
  assert.equal(check.status, 1, check.stderr);
  assert.equal(check.stdout, `${file}: sections would move\n  /blocks/3 -> /blocks/1: apple\n  /blocks/7 -> /blocks/5: Mango\n  /blocks/1 -> /blocks/7: Zebra\n`);
  assert.deepEqual(read(file), glossary(), '--check changes nothing');
  const write = await call(['format', file, '--write', '--sort-sections', '2']);
  assert.equal(write.status, 0, write.stderr);
  assert.match(write.stdout, /: formatted\n {2}\/blocks\/3 -> \/blocks\/1: apple\n/);
  assert.deepEqual(ids(read(file)), SORTED);
  const again = await call(['format', file, '--check', '--sort-sections', '2']);
  assert.equal(again.status, 0, again.stdout);
});

test('meta.sortSections 2 sorts on every format run with no flag; a bad level is refused', async () => {
  const doc = { ...glossary(), meta: { sortSections: 2 } };
  const file = put('opted.json', doc);
  const check = await call(['format', file, '--check']);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /sections would move/);
  const print = await call(['format', file]);
  assert.equal(print.status, 0, print.stderr);
  assert.deepEqual(ids(JSON.parse(print.stdout)), SORTED);
  const bad = await call(['format', put('bad.json', { ...glossary(), meta: { sortSections: 9 } }), '--check']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /meta\.sortSections must be a whole number from 1 to 6, not 9/);
});

test('--sort-sections takes 1 to 6 only', async () => {
  const r = await call(['format', put('range.json', glossary()), '--check', '--sort-sections', '7']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--sort-sections takes a whole number from 1 to 6/);
});

test('MCP format sort_sections gives the text format --sort-sections prints, and the sorted doc', async () => {
  const file = put('mcp.json', glossary());
  const cli = await call(['format', file, '--canonical', '--sort-sections', '2']);
  const format = async (args) => (await callTool({}, 'format', args)).structuredContent;
  const reply = await format({ doc: glossary(), sort_sections: 2 });
  assert.equal(reply.text, cli.stdout);
  assert.equal(reply.changed, true);
  assert.deepEqual(ids(reply.doc), SORTED);
  const opted = await format({ doc: { ...glossary(), meta: { sortSections: 2 } } });
  assert.deepEqual(ids(opted.doc), SORTED, "a doc's meta.sortSections sorts with no argument");
  await assert.rejects(format({ doc: glossary(), sort_sections: 0 }), /sort_sections must be a whole number from 1 to 6/);
});
