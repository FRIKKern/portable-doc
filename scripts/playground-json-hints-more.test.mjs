// More usual mistakes the playground's JSON message names: curly quotes pasted from a word
// processor or chat, a raw line break inside a string, undefined, NaN or Infinity, a missing colon.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hintAt } from './playground/json-hints.js';
import { parseJson } from './playground/parse.js';

const error = (text) => parseJson(text).error;
const curly = 'curly quotes: JSON strings take straight double quotes';
const words = 'undefined, NaN and Infinity are not JSON values; use null or a number';

test('curly quotes are named, double or single, in key or value place', () => {
  assert.deepEqual(error('{“blocks”: []}'), { line: 1, column: 2, message: `unexpected "“": ${curly}` });
  assert.deepEqual(error('{"a":\n  ‘x’}'), { line: 2, column: 3, message: `unexpected "‘": ${curly}` });
  assert.equal(parseJson('{"a": "“quoted”"}').ok, true);
});

test('a raw line break inside a string is named at the break', () => {
  assert.deepEqual(error('{"a": "x\ny"}'), { line: 1, column: 9, message: 'unexpected "\\n": a line break inside a string: write \\n' });
  assert.deepEqual(error('{"a": 1,\n "b": "x\r\n"}'), { line: 2, column: 9, message: 'unexpected "\\r": a line break inside a string: write \\n' });
});

test('undefined, NaN and Infinity are named', () => {
  assert.deepEqual(error('{"a": undefined}'), { line: 1, column: 7, message: `unexpected "u": ${words}` });
  assert.deepEqual(error('{"a": NaN}'), { line: 1, column: 7, message: `unexpected "N": ${words}` });
  assert.deepEqual(error('[1,\n -Infinity]'), { line: 2, column: 2, message: `unexpected "-": ${words}` });
  assert.equal(hintAt('[NaNa]', 1), null);
});

test('a missing colon after a key is named, not taken for a missing comma', () => {
  assert.deepEqual(error('{"a" "b"}'), { line: 1, column: 6, message: 'unexpected "\\"": a colon is missing after the key' });
  assert.deepEqual(error('{"x": 1, "a\\"b" 2}'), { line: 1, column: 17, message: 'unexpected "2": a colon is missing after the key' });
  assert.deepEqual(error('{"a": "x" "b": 1}'), { line: 1, column: 11, message: 'unexpected "\\"": a comma is missing between two items' });
  assert.deepEqual(error('["a" "b"]'), { line: 1, column: 6, message: 'unexpected "\\"": a comma is missing between two items' });
});

test('the five hints already shipped keep their words', () => {
  assert.deepEqual(error('[1,]'), { line: 1, column: 4, message: 'unexpected "]": JSON allows no comma after the last item' });
  assert.deepEqual(error("{'a': 1}"), { line: 1, column: 2, message: `unexpected "'": single quotes: JSON strings take double quotes` });
  assert.deepEqual(error('{a: 1}'), { line: 1, column: 2, message: 'unexpected "a": a key needs double quotes' });
  assert.deepEqual(error('# x\n{}'), { line: 1, column: 1, message: 'unexpected "#": JSON has no comments' });
  assert.deepEqual(error('[1 2]'), { line: 1, column: 4, message: 'unexpected "2": a comma is missing between two items' });
});
