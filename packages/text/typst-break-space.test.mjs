// SPDX-License-Identifier: Apache-2.0
// fromTypst: a line break's \ takes the spaces on either side of it, as Typst lays it out, so the a \ then
// b on the next line that toTypst writes for a line break reads back as a, a break and b, not as "a \nb".
// Spaces anywhere else, an escaped \ and a \ before a space are read as before, and a long run of spaces
// or of breaks reads in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTypst } from './typst-import.js';
import { toTypst } from './typst.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const read = (s) => fromTypst(s).doc.blocks;

test('a line break toTypst writes reads back with no space before it', () => {
  const doc = [p(t('first line\nsecond line\nthird'))];
  assert.equal(toTypst(doc), 'first line \\\nsecond line \\\nthird\n');
  assert.deepEqual(read(toTypst(doc)), doc);
  const quote = [{ type: 'blockquote', content: [t('to be\nor not')] }];
  assert.deepEqual(read(toTypst(quote)), quote);
});

test('the spaces on both sides of a break go, whatever the marks beside it', () => {
  assert.deepEqual(read('a   \\\n   b'), [p(t('a\nb'))]);
  assert.deepEqual(read('a\t\\\nb'), [p(t('a\nb'))]);
  assert.deepEqual(read('a\\\nb'), [p(t('a\nb'))]);
  assert.deepEqual(read('*bold* \\\n_it_'), [p({ type: 'strong', children: [t('bold')] }, t('\n'), { type: 'em', children: [t('it')] })]);
  assert.deepEqual(read('😀 \\\n😀'), [p(t('😀\n😀'))]);
});

test('spaces elsewhere, an escaped \\ and a \\ before a space are kept as before', () => {
  assert.deepEqual(read('a  b'), [p(t('a  b'))]);
  assert.deepEqual(read('a \\\\ b'), [p(t('a \\ b'))]);
  assert.deepEqual(read('a \\\\\\\nb'), [p(t('a \\\nb'))]);
  assert.deepEqual(read('a _b_ c'), [p(t('a '), { type: 'em', children: [t('b')] }, t(' c'))]);
});

test('long runs of spaces and of breaks read in linear time', () => {
  const spaces = `a${' '.repeat(200_000)}b`;
  assert.equal(underBudget(250, () => read(spaces))[0].content[0].value, spaces);
  const breaks = `${'w  \\\n'.repeat(50_000)}end`;
  assert.equal(underBudget(500, () => read(breaks))[0].content[0].value, `${'w\n'.repeat(50_000)}end`);
});
