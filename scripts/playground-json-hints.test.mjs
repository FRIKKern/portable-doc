// When the playground's JSON does not parse, the message names the usual mistake (a comma after
// the last item, single quotes, a bare key, a comment, a missing comma), not only the character.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hintAt } from './playground/json-hints.js';
import { parseJson } from './playground/parse.js';

const error = (text) => parseJson(text).error;

test('a comma after the last item is named, at the line and column of the closing bracket', () => {
  assert.deepEqual(error('{"blocks": [1,]}'), { line: 1, column: 15, message: 'unexpected "]": JSON allows no comma after the last item' });
  assert.deepEqual(error('{\n  "a": 1,\n}'), { line: 3, column: 1, message: 'unexpected "}": JSON allows no comma after the last item' });
});

test('single quotes, a bare key, a comment and a missing comma each name their mistake', () => {
  assert.deepEqual(error("{'blocks': []}"), { line: 1, column: 2, message: `unexpected "'": single quotes: JSON strings take double quotes` });
  assert.deepEqual(error('{blocks: []}'), { line: 1, column: 2, message: 'unexpected "b": a key needs double quotes' });
  assert.deepEqual(error('// x\n{}'), { line: 1, column: 1, message: 'unexpected "/": JSON has no comments' });
  assert.deepEqual(error('{"a": 1 /* x */}'), { line: 1, column: 9, message: 'unexpected "/": JSON has no comments' });
  assert.deepEqual(error('[1 2]'), { line: 1, column: 4, message: 'unexpected "2": a comma is missing between two items' });
  assert.deepEqual(error('{"a": "x"\n "b": 1}'), { line: 2, column: 2, message: 'unexpected "\\"": a comma is missing between two items' });
});

test('an error with no usual mistake behind it keeps the plain message', () => {
  assert.deepEqual(error('{"a":'), { line: 1, column: 6, message: 'the text ends too early' });
  assert.deepEqual(error('["x", nope]'), { line: 1, column: 7, message: 'unexpected "n"' });
  assert.equal(hintAt('[1, 2', 5), null);
  assert.equal(hintAt('[1, ?]', 4), null);
});
