// SPDX-License-Identifier: Apache-2.0
// Plain text of an equation: a \ before one character that is not a letter is TeX's control symbol, kept as
// written. The tokenizer read \ alone and then the { as a group to open, so \{x\} read \x\ and the braces
// were lost; \_ was read as a subscript, so a\_b read a_(b) with the \ cut off.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPlainText } from './index.js';
import { texText } from './tex-text.js';

const plain = (tex) => toPlainText([{ type: 'equation', tex }]);

test('escaped braces stay as written, not opened as a group', () => {
  assert.equal(texText('\\{x\\}'), '\\{x\\}');
  assert.equal(plain('A = \\{1, 2\\}'), 'A = \\{1, 2\\}\n');
  assert.equal(texText('\\{ x \\in A \\}'), '\\{ x ∈ A \\}');
});

test('an escaped underscore or caret is no script', () => {
  assert.equal(texText('a\\_b'), 'a\\_b');
  assert.equal(texText('x\\^2'), 'x\\^2');
});

test('other control symbols and scripts after them keep their place', () => {
  assert.equal(texText('100\\%'), '100\\%');
  assert.equal(texText('a\\,b'), 'a\\,b');
  assert.equal(texText('a \\\\ b'), 'a \\\\ b');
  assert.equal(texText('\\}^2'), '\\}²');
  assert.equal(texText('x\\'), 'x\\');
});
