// SPDX-License-Identifier: Apache-2.0
// toDjot: a : right after a ] is written \:. A paragraph opening on a link whose words hold ]: was written
// [a\]: b](https://e.x/a), and a line opening [words]: reads as a reference definition, the paragraph lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toDjot } from './writers/djot.js';
import { fromDjot } from './djot-import.js';

const t = (value) => ({ type: 'text', value });
const link = (...children) => ({ type: 'link', href: 'https://e.x/a', children });
const para = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const back = (doc) => fromDjot(toDjot(doc)).doc.blocks;

test('a link opening a paragraph with ]: in its words reads back whole', () => {
  const doc = para(link(t('a]: b')), t(' tail'));
  assert.equal(toDjot(doc), '[a\\]\\: b](https://e.x/a) tail\n');
  assert.deepEqual(back(doc), doc.blocks);
});

test(']: with no space after it, and its words split over two runs, read back whole', () => {
  for (const doc of [para(link(t(']:`'))), para(link(t('a]:b')))]) assert.deepEqual(back(doc), doc.blocks);
  assert.deepEqual(back(para(link(t('a]'), t(': b')))), para(link(t('a]: b'))).blocks);
});

test('a : after other characters is written as it was', () => {
  assert.equal(toDjot(para(t('a: b [c]'))), 'a: b \\[c\\]\n');
  assert.equal(toDjot(para(t('x]: y'))), 'x\\]\\: y\n');
  assert.deepEqual(back(para(t('x]: y'))), para(t('x]: y')).blocks);
});
