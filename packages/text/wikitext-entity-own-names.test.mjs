// SPDX-License-Identifier: Apache-2.0
// Wikitext import looked an entity's name up in a plain object, so &constructor; found the object's inherited
// constructor and read back as the words "function Object() { [native code] }". Only the import's own entity
// names are read now; any other name, inherited or not, stays as written, in words and in a link's address.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromWikitext } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const read = (s) => fromWikitext(s).doc.blocks;

test('an entity named like an inherited member stays as written', () => {
  assert.deepEqual(read('a &constructor; b'), [p(t('a &constructor; b'))]);
  assert.deepEqual(read('&CONSTRUCTOR; &Constructor;'), [p(t('&CONSTRUCTOR; &Constructor;'))]);
});

test('the import still reads its own entity names', () => {
  assert.deepEqual(read('a &amp; b &lt; c &nbsp;d &MDASH; e'), [p(t('a & b < c  d — e'))]);
});

test('an inherited name in a link address is kept, not made into source text', () => {
  const blocks = read('[https://x.test/a&constructor;b words]');
  const json = JSON.stringify(blocks);
  assert.ok(!json.includes('native code'), json);
  assert.ok(json.includes('constructor'), json);
});
