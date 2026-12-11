// SPDX-License-Identifier: Apache-2.0
// withinTime turns what V8 cannot hold into the caller's refusal, not an internal error.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withinTime } from './time-limit.js';

const refuse = (error) => Object.assign(new Error(`refused: ${error.message}`), { refused: true });
const timeout = () => new Error('timed out');
const thrown = (work) => {
  try {
    withinTime(500, work, timeout, refuse);
  } catch (error) {
    return error;
  }
  assert.fail('withinTime returned');
};

test('a pattern V8 runs out of stack compiling is refused in plain words, without the pattern', () => {
  // The message V8 gives, as Homebrew's node@22 gives it for 4,000 letters with the i and u flags.
  const pattern = 'a'.repeat(4000);
  const error = thrown(() => {
    throw new SyntaxError(`Invalid regular expression: /${pattern}/iu: Stack overflow`);
  });
  assert.equal(error.refused, true);
  assert.equal(error.message, 'refused: this Node ran out of stack compiling the pattern (V8 stack overflow)');
});

test('a pattern this Node runs out of stack on, if any, is refused the same way, not thrown raw', () => {
  // No length overflows every Node, so this only meets V8's own error where it does; the test above holds the shape.
  const pattern = `${'a'.repeat(4000)}b`;
  const error = (() => {
    try {
      withinTime(500, () => new RegExp(pattern, 'iu').test(''), timeout, refuse);
    } catch (e) {
      return e;
    }
    return null;
  })();
  assert.ok(error === null || error.refused, String(error?.message).slice(0, 200));
});

test('other syntax errors still throw as they are', () => {
  const error = thrown(() => new RegExp('(', 'u'));
  assert.ok(error instanceof SyntaxError && !error.refused, error.message);
  const overflow = thrown(() => {
    throw new SyntaxError('Unexpected token: Stack overflow nearby');
  });
  assert.ok(!overflow.refused, overflow.message);
});
