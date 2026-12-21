// SPDX-License-Identifier: Apache-2.0
// toMuse: two marks of one kind side by side, = code then = code or _ underline then _ underline, are
// parted by an empty <verbatim>, as two * marks already were, so =a= then =b= is not written =a==b=,
// which fromMuse reads as one code holding a==b, and _a_ then _b_ is not _a__b_, one underline of a__b.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMuse } from './muse-import.js';
import { toMuse } from './writers/muse.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const write = (...content) => toMuse({ blocks: [{ type: 'paragraph', content }] }, { body: true });
const read = (s) => fromMuse(s).doc.blocks[0].content;
const flat = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : flat(n.children ?? []))).join('');

test('two code runs side by side read back as their own words, no == between them', () => {
  const out = write(t('~#\\.', ['code']), t('^', ['code']));
  assert.equal(out, '=~#\\.=<verbatim></verbatim>=^=\n');
  assert.equal(flat(read(out)), '~#\\.^');
  // A code leaf then a code node, as an importer writes one.
  const node = write(t('npm', ['code']), { type: 'code', value: 'install' });
  assert.equal(node, '=npm=<verbatim></verbatim>=install=\n');
  assert.equal(flat(read(node)), 'npminstall');
});

test('two underline runs side by side read back as two underlines, no __ between them', () => {
  const out = write(t('x', ['underline']), t('y', ['underline', 'italic']));
  assert.equal(out, '_x_<verbatim></verbatim>_*y*_\n');
  const back = read(out);
  assert.equal(flat(back), 'xy');
  assert.deepEqual(back.map((n) => n.type), ['underline', 'underline']);
});

test('marks of other kinds side by side, and words between, are left joined', () => {
  assert.equal(write(t('a', ['code']), t('b', ['bold', 'code'])), '=a=**=b=**\n');
  assert.equal(write(t('a', ['code']), t(' '), t('b', ['code'])), '=a= =b=\n');
  assert.equal(write(t('a', ['underline']), t('b', ['code'])), '_a_=b=\n');
  // Doc text holding = or _ is in <verbatim> already: nothing more goes between.
  const words = write(t('a='), t('=b'));
  assert.equal(words, 'a<verbatim>=</verbatim><verbatim>=</verbatim>b\n');
  assert.equal(flat(read(words)), 'a==b');
});

test('many code runs side by side are written in time linear in their count', () => {
  const runs = Array.from({ length: 20000 }, (_, i) => t(`c${i}`, ['code']));
  const out = underBudget(2000, () => write(...runs));
  assert.equal((out.match(/<verbatim><\/verbatim>/g) ?? []).length, 19999);
});
