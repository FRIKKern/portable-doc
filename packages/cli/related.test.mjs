// SPDX-License-Identifier: Apache-2.0
// portable-doc related: names the docs most like each doc by shared words, tags and links, and --write keeps one Related section.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { relatedRows } from './commands/related.js';
import { main } from './index.js';

const t = (value) => ({ type: 'text', value });
const doc = (title, tags, text, more = []) => ({ title, meta: { tags }, blocks: [{ type: 'heading', level: 1, content: [t(title)] }, { type: 'paragraph', content: [t(text), ...more] }] });
const link = (href) => ({ type: 'link', href, children: [t('see')] });
const DOCS = {
  'tides.json': doc('Tides', ['sea'], 'High tide and low tide tables for the moorings, tide times set by the moon.'),
  'moon.json': doc('Moon', ['sea'], 'The moon pulls the tide; tide tables follow the moon, high tide twice a day at the moorings.'),
  'fuel.json': doc('Fuel', [], 'The fuel dock sells diesel to boats.'),
  'cafe.json': doc('Cafe', [], 'Coffee and buns by the office.'),
  'office.json': doc('Office', [], 'The office opens at nine.'),
};

/** A temp git root holding DOCS under docs/. */
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'related-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  for (const [name, d] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, 'docs', name), `${JSON.stringify(d, null, 2)}\n`);
  return dir;
}

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, 'docs', name), 'utf8'));
const first = (rows, name) => rows.find((r) => r.doc === name).related[0]?.doc;

test('two docs that share many words and a tag each list the other first', async () => {
  const dir = folder();
  const r = await call(dir, ['related', 'docs', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => x.doc), ['docs/cafe.json', 'docs/fuel.json', 'docs/moon.json', 'docs/office.json', 'docs/tides.json']);
  assert.equal(first(rows, 'docs/tides.json'), 'docs/moon.json');
  assert.equal(first(rows, 'docs/moon.json'), 'docs/tides.json');
  for (const row of rows) for (const m of row.related) assert.equal(m.score, Math.round(m.score * 100) / 100);
  const text = await call(dir, ['related', 'docs', '--top', '1']);
  assert.match(text.stdout, /^docs\/moon\.json\n {2}\d\.\d\d {2}docs\/tides\.json\n/m);
});

test('a link between two docs raises their score, in either direction', () => {
  const plain = Object.entries(DOCS).map(([file, d]) => ({ file, doc: d }));
  const score = (rows) => rows.find((r) => r.doc === 'fuel.json').related.find((m) => m.doc === 'cafe.json')?.score ?? 0;
  const before = score(relatedRows(plain));
  const linked = plain.map((d) => (d.file === 'cafe.json' ? { file: d.file, doc: doc('Cafe', [], 'Coffee and buns by the office.', [link('./fuel.json')]) } : d));
  assert.ok(score(relatedRows(linked)) > before, 'the link from cafe to fuel counts for fuel too');
});

test('--write adds one Related section, and a second run replaces it', async () => {
  const dir = folder();
  assert.equal((await call(dir, ['related', 'docs', '--write'])).status, 0);
  const once = read(dir, 'tides.json');
  const at = once.blocks.findIndex((b) => b.id === 'related');
  assert.equal(at, once.blocks.length - 2);
  assert.deepEqual(once.blocks[at].content, [t('Related')]);
  assert.equal(once.blocks[at + 1].id, 'related-list');
  assert.deepEqual(once.blocks[at + 1].items[0], [{ type: 'link', href: './moon.json', children: [t('Moon')] }]);
  assert.equal((await call(dir, ['related', 'docs', '--write', '--top', '1'])).status, 0);
  const twice = read(dir, 'tides.json');
  assert.equal(twice.blocks.filter((b) => b.id === 'related').length, 1);
  assert.equal(twice.blocks.length, once.blocks.length);
  assert.equal(twice.blocks.at(-1).items.length, 1);
  const again = await call(dir, ['related', 'docs', '--json', '--top', '1']);
  assert.equal(first(JSON.parse(again.stdout), 'docs/tides.json'), 'docs/moon.json', 'the section written is not counted as words or links');
  assert.equal((await call(dir, ['validate', 'docs'])).status, 0);
});

test('--doc lists only that doc, and a doc not read is a usage error', async () => {
  const dir = folder();
  const r = await call(dir, ['related', 'docs', '--doc', 'docs/moon.json', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((x) => x.doc), ['docs/moon.json']);
  const missing = await call(dir, ['related', 'docs', '--doc', 'docs/nope.json']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /not one of the docs read/);
  assert.equal((await call(dir, ['related', 'docs', '--top', '11'])).status, 2);
});
