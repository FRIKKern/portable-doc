// SPDX-License-Identifier: Apache-2.0
// A / beside a mark's *: toFountain wrote path/ then *x* then /more as path/*x*/more, which fromFountain
// read as a /* boneyard */ and dropped, words and all. toFountain now writes one zero-width space between
// a / and a * side by side, and fromFountain takes that one space out again after it cuts boneyards, so
// the words read back as written, a doc's own zero-width spaces stay, and a boneyard written by hand is
// still left out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toFountain } from './writers/fountain.js';
import { fromFountain } from './fountain-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const plain = (n) => (n.type === 'text' ? n.value : (n.children ?? []).map(plain).join(''));
const words = (blocks) => blocks.map((b) => (b.content ?? []).map(plain).join(''));
const back = (doc) => fromFountain(toFountain(doc));

test('a / before an em and a / after it read back with the em, no boneyard dropped', () => {
  const { doc, notices } = back([p(t('path/'), t('x', ['em']), t('/more'))]);
  assert.deepEqual(doc.blocks[0].content, [t('path/'), { type: 'em', children: [t('x')] }, t('/more')]);
  assert.deepEqual(notices, []);
});

test('strong runs that meet a / keep every word', () => {
  for (const parts of [[t('a/', ['strong']), t('/b', ['strong'])], [t('see '), t('x', ['strong']), t('/'), t('y', ['em']), t(' end')], [t('1/'), t('2', ['u']), t('*/ 3')]]) {
    const out = toFountain([p(...parts)]);
    assert.ok(!/\/\*|\*\//.test(out), `${JSON.stringify(out)} holds no /* or */`);
    const { doc, notices } = fromFountain(out);
    assert.deepEqual(words(doc.blocks), [parts.map((n) => n.value).join('')], JSON.stringify(out));
    assert.deepEqual(notices, []);
  }
});

test('a doc\'s own zero-width spaces beside a / and a * stay, one for one', () => {
  for (const parts of [[t('a/​'), t('b', ['em'])], [t('c', ['strong']), t('​​/d')], [t('/​*​/')]]) {
    assert.deepEqual(words(back([p(...parts)]).doc.blocks), [parts.map((n) => n.value).join('')]);
  }
});

test('a boneyard written by hand is still left out, and many / and * side by side read in linear time', () => {
  const { doc, notices } = fromFountain('Keep this. /* cut that */ And this.\n');
  assert.deepEqual(words(doc.blocks), ['Keep this.  And this.']);
  assert.deepEqual(notices.map((n) => n.code), ['fountain_boneyard_dropped']);
  const many = Array.from({ length: 40_000 }, (_, i) => (i % 2 ? t('x', ['em']) : t('/')));
  const out = underBudget(1000, () => toFountain([p(...many)]));
  const read = underBudget(1000, () => fromFountain(out));
  assert.deepEqual(words(read.doc.blocks), [many.map((n) => n.value).join('')]);
  assert.deepEqual(read.notices, []);
});
