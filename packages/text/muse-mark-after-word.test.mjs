// SPDX-License-Identifier: Apache-2.0
// toMuse: a mark that opens right after a letter or digit is parted from it by an empty <verbatim>,
// so ab then bold c reads back as ab and the bold c, not as the words ab**c**. Muse opens a mark only
// after no letter, as fromMuse reads it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMuse } from './muse-import.js';
import { toMuse } from './writers/muse.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => [{ type: 'paragraph', content }];
const back = (doc) => fromMuse(toMuse(doc)).doc.blocks[0].content;

test('a mark right after a letter or digit is parted from it, and reads back', () => {
  assert.equal(toMuse(p(t('ab'), t('c', ['bold']))), 'ab<verbatim></verbatim>**c**\n');
  assert.deepEqual(back(p(t('ab'), t('c', ['bold']))), [t('ab'), { type: 'strong', children: [t('c')] }]);
  assert.deepEqual(back(p(t('ab'), t('c', ['italic']))), [t('ab'), { type: 'em', children: [t('c')] }]);
  assert.deepEqual(back(p(t('ab'), t('c', ['code']))), [t('ab'), { type: 'code', value: 'c' }]);
  assert.deepEqual(back(p(t('ab'), t('c', ['underline']))), [t('ab'), { type: 'underline', children: [t('c')] }]);
  assert.deepEqual(back(p(t('x9'), t('c', ['bold']))), [t('x9'), { type: 'strong', children: [t('c')] }]);
  // Bold, plain, bold: the second bold opens after the plain word.
  assert.deepEqual(back(p(t('a', ['bold']), t('b'), t('c', ['bold']))), [
    { type: 'strong', children: [t('a')] }, t('b'), { type: 'strong', children: [t('c')] },
  ]);
  // A mark inside a mark, after a letter of the outer one's words.
  assert.deepEqual(back(p({ type: 'strong', children: [t('a'), t('b', ['italic'])] })), [
    { type: 'strong', children: [t('a'), { type: 'em', children: [t('b')] }] },
  ]);
});

test('a mark after a space or a sign is written as before', () => {
  assert.equal(toMuse(p(t('a '), t('c', ['bold']))), 'a **c**\n');
  assert.equal(toMuse(p(t('a('), t('c', ['bold']))), 'a(**c**\n');
  assert.equal(toMuse(p(t('c', ['bold']), t('ab'))), '**c**ab\n');
});
