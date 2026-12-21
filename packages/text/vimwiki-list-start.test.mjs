// SPDX-License-Identifier: Apache-2.0
// fromVimwiki: a numbered list starts at its first item's number, so a list toVimwiki writes from 3
// (3. 4. ...) reads back starting at 3, not restarted at 1. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromVimwiki } from './vimwiki-import.js';
import { toVimwiki } from './writers/vimwiki.js';

const t = (value) => ({ type: 'text', value });
const read = (wiki) => fromVimwiki(wiki).doc.blocks;

test('a numbered list keeps the number it starts at', () => {
  assert.deepEqual(read('3. tent\n4. stove\n'), [{ type: 'list', ordered: true, start: 3, items: [[t('tent')], [t('stove')]] }]);
  assert.deepEqual(read('12) tent\n'), [{ type: 'list', ordered: true, start: 12, items: [[t('tent')]] }]);
  assert.deepEqual(read('0. tent\n'), [{ type: 'list', ordered: true, start: 0, items: [[t('tent')]] }]);
});

test('a list from 1, a # list and a bullet list carry no start', () => {
  assert.deepEqual(read('1. tent\n2. stove\n'), [{ type: 'list', ordered: true, items: [[t('tent')], [t('stove')]] }]);
  assert.deepEqual(read('# tent\n# stove\n'), [{ type: 'list', ordered: true, items: [[t('tent')], [t('stove')]] }]);
  assert.deepEqual(read('- tent\n'), [{ type: 'list', ordered: false, items: [[t('tent')]] }]);
  assert.equal('start' in read('99999999999999999999. tent\n')[0], false);
});

test('a nested numbered list keeps its own start', () => {
  const [list] = read('1. pack\n    5. tent\n    6. stove\n');
  assert.equal('start' in list, false);
  assert.deepEqual(list.items[0].children, [{ type: 'list', ordered: true, start: 5, items: [[t('tent')], [t('stove')]] }]);
});

test('a list toVimwiki writes from 3 reads back from 3', () => {
  const doc = { type: 'doc', blocks: [{ type: 'list', ordered: true, start: 3, items: [[t('tent')], [t('stove')]] }] };
  assert.equal(toVimwiki(doc), '3. tent\n4. stove\n');
  assert.deepEqual(read(toVimwiki(doc)), doc.blocks);
});
