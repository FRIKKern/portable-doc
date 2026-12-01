// The playground's 'Show me' on a parse error puts the caret at the error's line and column:
// offsetOf turns them back into an offset, counting columns by code point as parseJson does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineColumn, offsetOf, parseJson } from './playground/parse.js';

const roundTrips = (text) => {
  for (let offset = 0; offset <= text.length; offset += 1) {
    // An offset inside a surrogate pair is no place a caret can stand.
    if (/[\uDC00-\uDFFF]/.test(text[offset] ?? '')) continue;
    const { line, column } = lineColumn(text, offset);
    assert.equal(offsetOf(text, line, column), offset, `offset ${offset} of ${JSON.stringify(text)}`);
  }
};

test('offsetOf inverts lineColumn for ASCII', () => {
  roundTrips('{\n  "blocks": [\n    { "type": "x", }\n  ]\n}');
  assert.equal(offsetOf('ab\ncd', 2, 2), 4);
});

test('offsetOf inverts lineColumn after an emoji', () => {
  const text = '["\u{1F600}", nope]';
  roundTrips(text);
  roundTrips('{\n  "a": "\u{1F600}\u{1F600}x",\n  b\n}');
  const { line, column } = parseJson(text).error;
  assert.equal(text[offsetOf(text, line, column)], 'n', 'the caret lands on the character parseJson names');
});

test('offsetOf inverts lineColumn on the last line, and stops at the end of a line or the text', () => {
  roundTrips('[1,\n2,\n3');
  const text = '[1, 2';
  const { line, column } = parseJson(text).error;
  assert.equal(offsetOf(text, line, column), text.length, 'the text ends too early: the caret goes to the end');
  assert.equal(offsetOf('ab\ncd', 1, 9), 2, 'a column past its line stops at the line end');
  assert.equal(offsetOf('ab\ncd', 7, 1), 5, 'a line past the text stops at its end');
});
