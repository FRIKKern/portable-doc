import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromRst, toRst } from './index.js';

const B = '\\';
const para = (value) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value }] }] });
const back = (doc) => fromRst(toRst(doc)).doc.blocks;

test('a paragraph of only backslashes comes back as its words, not as a transition', () => {
  for (const n of [2, 3, 5]) {
    const value = B.repeat(n);
    assert.deepEqual(back(para(value)), [{ type: 'paragraph', content: [{ type: 'text', value }] }], `${n} backslashes`);
  }
});

test('a line of backslashes is written with an escaped space in front, so it is no longer all one character', () => {
  assert.equal(toRst(para(B + B)), `${B} ${B.repeat(4)}\n`);
});

test('code of only backslashes, written as escaped text, keeps its characters', () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'code', value: B + B }] }] };
  assert.deepEqual(back(doc), [{ type: 'paragraph', content: [{ type: 'text', value: B + B }] }]);
});

test('a single backslash and other punctuation lines are written as before', () => {
  assert.equal(toRst(para(B)), `${B}${B}\n`);
  assert.equal(toRst(para('----')), `${B}----\n`);
  assert.deepEqual(back(para('----')), [{ type: 'paragraph', content: [{ type: 'text', value: '----' }] }]);
});
