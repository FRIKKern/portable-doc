// fromFountain title page: a key that shares its name with an inherited object member, like
// Constructor: or ToString:, is kept under its own words. The key table is read for own entries
// only, so such a key no longer becomes the text of a built-in function.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromFountain } from './fountain-import.js';

const page = (lines) => fromFountain(`${lines.join('\n')}\n\nINT. HOUSE - DAY\n\nHello.\n`).doc;

test('a title-page key named like an inherited member keeps its own name and value', () => {
  const doc = page(['Title: Big Fish', 'Constructor: Ann Lee', 'HasOwnProperty: yes', 'Valueof: x']);
  assert.equal(doc.title, 'Big Fish');
  assert.deepEqual(doc.meta, { constructor: 'Ann Lee', hasownproperty: 'yes', valueof: 'x' });
  for (const key of Object.keys(doc.meta)) assert.doesNotMatch(key, /native code|function/);
});

test('the known keys still map as before', () => {
  const doc = page(['Title: Big Fish', 'Authors: Ann', '    Bob', 'Draft date: 1 May', 'Contact: a', '    b']);
  assert.equal(doc.title, 'Big Fish');
  assert.deepEqual(doc.meta, { author: ['Ann', 'Bob'], date: '1 May', contact: 'a\nb' });
});
