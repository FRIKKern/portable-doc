// toTid: a space at the edge of a link's or inline code's words is written beside it, as a mark's
// edge space already is, so a, a link to " b" and c shows as a b c, not abc.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTid } from './tid.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const href = (h) => ({ type: 'link', attrs: { href: h } });
const tid = (...content) => toTid([{ type: 'paragraph', content }], { body: true });

test('a space at either edge of a link mark is written beside the link', () => {
  assert.equal(tid(t('a'), t(' b ', [href('https://e.x/')]), t('c')), 'a [[b|https://e.x/]] c\n');
  assert.equal(tid(t('a'), t(' b', [href('https://e.x/')]), t('c')), 'a [[b|https://e.x/]]c\n');
  assert.equal(tid(t('a'), t('b ', [href('https://e.x/')]), t('c')), 'a[[b|https://e.x/]] c\n');
  // Another doc by its name, and a link whose words a [[ ]] cannot hold.
  assert.equal(tid(t('a'), t(' trail ', [href('./trail.json')]), t('c')), 'a [[trail]] c\n');
  assert.equal(tid(t('a'), t(' x|y ', [href('https://e.x/')]), t('c')), 'a <a href="https://e.x/">x&#124;y</a> c\n');
  // A refused address is its words, its edge spaces kept too.
  assert.equal(tid(t('a'), t(' b ', [href('javascript:alert(1)')]), t('c')), 'a b c\n');
});

test('a link node, a marked link and a newline at the edge keep one space', () => {
  const node = { type: 'link', href: 'https://e.x/', children: [t(' b\n')] };
  assert.equal(tid(t('a'), node, t('c')), 'a [[b|https://e.x/]] c\n');
  // The mark goes round the link and the space stays outside both.
  assert.equal(tid(t('a'), t(' b ', ['bold', href('https://e.x/')]), t('c')), "a ''[[b|https://e.x/]]'' c\n");
  // Emoji at the edge are words, not space.
  assert.equal(tid(t('a'), t(' 😀b😀 ', [href('https://e.x/')]), t('c')), 'a [[😀b😀|https://e.x/]] c\n');
});

test('a space at the edge of inline code is written beside the code', () => {
  assert.equal(tid(t('a'), t(' b ', ['code']), t('c')), 'a `b` c\n');
  assert.equal(tid(t('a'), t('x`y ', ['code']), t('c')), 'a`` x`y `` c\n');
  assert.equal(tid(t('a'), { type: 'code', value: ' b' }, t('c')), 'a `b`c\n');
  assert.equal(tid(t('a'), t(' b ', ['italic', 'code']), t('c')), 'a //`b`// c\n');
});

test('words with no edge space, and words of only space, are written as before', () => {
  assert.equal(tid(t('a '), t('b', [href('https://e.x/')]), t(' c')), 'a [[b|https://e.x/]] c\n');
  assert.equal(tid(t('a'), t('b', ['code']), t('c')), 'a`b`c\n');
  assert.equal(tid(t('a'), t('   ', [href('https://e.x/')]), t('c')), 'a[[https://e.x/]]c\n');
  assert.equal(tid(t('a'), t('   ', ['code']), t('c')), 'a c\n');
});

test('many spaced links and codes write in linear time', () => {
  const n = 20_000;
  const content = [];
  for (let i = 0; i < n; i++) content.push(t(` w${i} `, [href(`https://e.x/${i}`)]), t(` c${i} `, ['code']));
  let out = '';
  underBudget(400, () => { out = tid(...content); });
  assert.ok(out.startsWith('[[w0|https://e.x/0]]  `c0`  [[w1|'));
  const long = ' '.repeat(200_000);
  underBudget(100, () => { out = tid(t('a'), t(`${long}b${long}`, [href('https://e.x/')]), t('c')); });
  assert.equal(out, 'a [[b|https://e.x/]] c\n');
});
