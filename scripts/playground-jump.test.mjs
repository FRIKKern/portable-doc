// Clicking a check error in the playground selects its place in the JSON: rangeOfPointer gives the
// offsets of the value at a check's path, in pretty or minified text, and the nearest parent when
// the path is gone since the check ran.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rangeOfPointer } from './playground/parse.js';

const DOC = { blocks: [{ type: 'paragraph', text: 'a [b] {c}' }, { type: 'heading', text: 'Hi "there"' }] };
const at = (text, pointer) => {
  const range = rangeOfPointer(text, pointer);
  return range && text.slice(range.start, range.end);
};

test('rangeOfPointer finds /blocks/1/type in pretty and minified JSON', () => {
  for (const text of [JSON.stringify(DOC, null, 2), JSON.stringify(DOC)]) {
    assert.equal(at(text, '/blocks/1/type'), '"heading"');
    assert.equal(at(text, '/blocks/1/text'), '"Hi \\"there\\""', 'escaped quotes stay inside the string');
    assert.equal(at(text, '/blocks/1'), JSON.stringify(DOC.blocks[1], null, text.includes('\n') ? 2 : 0).replace(/\n/g, '\n    '));
    assert.equal(at(text, ''), text, 'the empty path is the whole doc');
  }
});

test('rangeOfPointer reads escaped keys and decodes ~1 and ~0 in pointers', () => {
  const text = '{ "a/b": 1, "c~d": 2, "\\u0065": 3, "e\\"f": 4 }';
  assert.equal(at(text, '/a~1b'), '1');
  assert.equal(at(text, '/c~0d'), '2');
  assert.equal(at(text, '/e'), '3', 'a key written with \\u escapes matches its decoded name');
  assert.equal(at(text, '/e"f'), '4');
});

test('rangeOfPointer falls back to the nearest parent that is there', () => {
  const text = JSON.stringify(DOC, null, 2);
  const block = at(text, '/blocks/1');
  assert.equal(at(text, '/blocks/1/level'), block, 'a missing field selects its block');
  assert.equal(at(text, '/blocks/1/level/0'), block);
  assert.equal(at(text, '/blocks/7/type'), at(text, '/blocks'), 'a missing index selects the array');
  assert.equal(at(text, '/blocks/x'), at(text, '/blocks'), 'a non-number step in an array stops there');
  assert.equal(at(text, '/blocks/0/type/0'), '"paragraph"', 'a step into a string stops at the string');
});

test('rangeOfPointer takes the last of a repeated key, as JSON.parse does, and skips a leading BOM', () => {
  assert.equal(at('{"a": 1, "a": [2]}', '/a/0'), '2');
  assert.equal(at('﻿ {"a": true}', '/a'), 'true');
});

test('rangeOfPointer gives null when the text holds no value, and stops at the parent when the rest is cut', () => {
  assert.equal(rangeOfPointer('', '/a'), null);
  assert.equal(rangeOfPointer('  {"a": ', '/a'), null);
  assert.equal(at('[{"a": 1}, {"b": ', '/1/b'), null, 'the root itself is cut: nothing to select');
});
