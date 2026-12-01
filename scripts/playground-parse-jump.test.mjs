// The playground's "Show me" on a JSON parse error puts the caret at the error: offsetOf turns
// parseJson's line and column (columns in code points) back into an offset, the inverse of lineColumn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineColumn, offsetOf, parseJson } from './playground/parse.js';

const inverts = (text) => {
  for (let offset = 0; offset <= text.length; offset += 1) {
    // An offset inside a surrogate pair is no place a caret can be.
    if (/[\uDC00-\uDFFF]/.test(text[offset] ?? '')) continue;
    const { line, column } = lineColumn(text, offset);
    assert.equal(offsetOf(text, line, column), offset, `offset ${offset} in ${JSON.stringify(text)}`);
  }
};

test('offsetOf inverts lineColumn for ASCII', () => {
  inverts('{\n  "blocks": [\n    { "type": "x" }\n  ]\n}');
});

test('offsetOf inverts lineColumn after an emoji', () => {
  const text = '{ "a": "😀", "b": "é😀x" }';
  inverts(text);
  assert.equal(offsetOf(text, 1, 10), text.indexOf('"', 8), 'the emoji counts as one column');
});

test('offsetOf inverts lineColumn on the last line, and stops at a line or the text end', () => {
  const text = '[\n  1,\n  2\n]';
  inverts(text);
  assert.equal(offsetOf(text, 4, 1), text.length - 1);
  assert.equal(offsetOf(text, 2, 99), text.indexOf('\n', 2), 'a column past the line end stops at its end');
  assert.equal(offsetOf(text, 9, 1), text.length, 'a line past the end stops at the text end');
});

test("a parse error's line and column point back at the bad character", () => {
  const text = '{\n  "a": "😀",\n  "b": tru\n}';
  const parsed = parseJson(text);
  assert.equal(parsed.ok, false);
  assert.equal(text[offsetOf(text, parsed.error.line, parsed.error.column)], 't');
});
