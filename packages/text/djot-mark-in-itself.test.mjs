// SPDX-License-Identifier: Apache-2.0
// toDjot: a mark open again inside itself, or set twice on one run (strong and bold), is written once, so
// *a *b* c* never comes out: it read back as a strong "a *b" and the words " c*".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toDjot } from './writers/djot.js';
import { fromDjot } from './djot-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (content) => ({ blocks: [{ type: 'paragraph', content }] });
const back = (content) => fromDjot(toDjot(para(content))).doc.blocks[0].content;

test('a strong in a strong is written once and reads back as one strong', () => {
  const doc = [{ type: 'strong', children: [t('a '), { type: 'strong', children: [t('b')] }, t(' c')] }];
  assert.equal(toDjot(para(doc)), '*a b c*\n');
  assert.deepEqual(back(doc), [{ type: 'strong', children: [t('a b c')] }]);
});

test('an em in an em around an emoji reads back whole', () => {
  const doc = [{ type: 'em', children: [t('a '), { type: 'em', children: [t('b 😀')] }, t(' c')] }];
  assert.deepEqual(back(doc), [{ type: 'em', children: [t('a b 😀 c')] }]);
});

test('a run marked strong and bold is wrapped once', () => {
  assert.equal(toDjot(para([t('x', ['strong', 'bold'])])), '*x*\n');
  assert.deepEqual(back([t('x', ['strong', 'bold'])]), [{ type: 'strong', children: [t('x')] }]);
});

test('a leaf marked strong inside a strong keeps only its other marks', () => {
  const doc = [{ type: 'strong', children: [t('a '), t('b', ['strong', 'em']), t(' c')] }];
  assert.equal(toDjot(para(doc)), '*a _b_ c*\n');
  assert.deepEqual(back(doc), [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b')] }, t(' c')] }]);
});

test('a strong in an em in a strong is written in the outer strong alone', () => {
  const doc = [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b '), { type: 'strong', children: [t('c')] }] }, t(' d')] }];
  assert.deepEqual(back(doc), [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b c')] }, t(' d')] }]);
});

test('different marks side by side and one in another are kept as before', () => {
  const doc = [{ type: 'strong', children: [t('a')] }, t(' '), { type: 'em', children: [t('b')] }];
  assert.equal(toDjot(para(doc)), '*a* _b_\n');
});

test('20,000 strongs in one strong are written in linear time', () => {
  const kids = [];
  for (let i = 0; i < 20000; i++) kids.push({ type: 'strong', children: [t(`w${i}`, ['bold'])] }, t(' '));
  const doc = para([{ type: 'strong', children: kids }]);
  const out = underBudget(1000, () => toDjot(doc));
  assert.equal((out.match(/\*/g) ?? []).length, 2);
  assert.equal(fromDjot(out).doc.blocks[0].content.length, 1);
});
