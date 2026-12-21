// SPDX-License-Identifier: Apache-2.0
// toHaddock: a mark open again inside itself is written once, so __a __b__ c__ never comes out: Haddock read
// it back as the words "a " and a strong "b c", and /a /b/ c/ as "a " and an emphasis "b c".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toHaddock } from './writers/haddock.js';
import { fromHaddock } from './haddock-import.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (content) => ({ blocks: [{ type: 'paragraph', content }] });
const back = (content) => fromHaddock(toHaddock(para(content))).doc.blocks[0].content;

test('a strong in a strong is written once and reads back as one strong', () => {
  const doc = [{ type: 'strong', children: [t('a '), { type: 'strong', children: [t('b')] }, t(' c')] }];
  assert.equal(toHaddock(para(doc)), '__a b c__\n');
  assert.deepEqual(back(doc), [{ type: 'strong', children: [t('a b c')] }]);
});

test('an em in an em is written once and reads back as one em', () => {
  const doc = [{ type: 'em', children: [t('a '), { type: 'em', children: [t('b')] }, t(' c')] }];
  assert.equal(toHaddock(para(doc)), '/a b c/\n');
  assert.deepEqual(back(doc), [{ type: 'em', children: [t('a b c')] }]);
});

test('a leaf marked strong inside a strong keeps only its other marks', () => {
  const doc = [{ type: 'strong', children: [t('a '), t('b', ['strong', 'em']), t(' c')] }];
  assert.equal(toHaddock(para(doc)), '__a /b/ c__\n');
  assert.deepEqual(back(doc), [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b')] }, t(' c')] }]);
});

test('a strong in an em in a strong is written in the outer strong alone', () => {
  const doc = [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b '), { type: 'strong', children: [t('c')] }] }, t(' d')] }];
  assert.equal(toHaddock(para(doc)), '__a /b c/ d__\n');
  assert.deepEqual(back(doc), [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b c')] }, t(' d')] }]);
});

test('different marks side by side and one in another are kept as before', () => {
  assert.equal(toHaddock(para([{ type: 'strong', children: [t('a')] }, t(' '), { type: 'em', children: [t('b')] }])), '__a__ /b/\n');
  assert.equal(toHaddock(para([{ type: 'em', children: [t('a '), { type: 'strong', children: [t('b')] }, t(' c')] }])), '/a __b__ c/\n');
});

test('20,000 strongs in one strong are written in linear time', () => {
  const kids = [];
  for (let i = 0; i < 20000; i++) kids.push({ type: 'strong', children: [t(`w${i}`, ['bold'])] }, t(' '));
  const doc = para([{ type: 'strong', children: kids }]);
  const out = underBudget(2000, () => toHaddock(doc));
  assert.equal(out.split('__').length, 3);
});
