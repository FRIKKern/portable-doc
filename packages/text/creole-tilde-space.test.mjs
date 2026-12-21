// SPDX-License-Identifier: Apache-2.0
// fromCreole: a ~ before a space, a tab or a line break escapes nothing and reads back as itself, as a ~
// at the very end already did, so "costs ~ 5" keeps its ~ instead of reading as "costs  5".
// A ~ before any other character still escapes it. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCreole } from './creole-import.js';
import { toCreole } from './creole.js';

const t = (value) => ({ type: 'text', value });
const words = (s) => fromCreole(s).doc.blocks;
const para = (...content) => [{ type: 'paragraph', content }];

test('a ~ before a space, a tab or a line break is a ~', () => {
  assert.deepEqual(words('costs ~ 5 dollars'), para(t('costs ~ 5 dollars')));
  assert.deepEqual(words('~ first'), para(t('~ first')));
  assert.deepEqual(words('a ~\tb'), para(t('a ~\tb')));
  assert.deepEqual(words('a ~\nb'), para(t('a ~ b')));
  assert.deepEqual(words('**x ~ y**'), para({ type: 'strong', children: [t('x ~ y')] }));
});

test('a ~ before anything else still escapes it', () => {
  assert.deepEqual(words('a ~** b'), para(t('a ** b')));
  assert.deepEqual(words('a ~~ b'), para(t('a ~ b')));
  assert.deepEqual(words('end ~'), para(t('end ~')));
});

test('words with a ~ before a space read back whole from toCreole', () => {
  const doc = { type: 'doc', blocks: para(t('about ~ 5 and ~ more')) };
  assert.deepEqual(fromCreole(toCreole(doc)).doc.blocks, doc.blocks);
});
