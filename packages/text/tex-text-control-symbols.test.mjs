// SPDX-License-Identifier: Apache-2.0
// Plain text of an equation: a \ before one character that is not a letter is TeX's control symbol, kept as
// written. The tokenizer read \ alone and then the { as a group to open, so \{x\} read \x\ and the braces
// were lost; \_ was read as a subscript, so a\_{bc} read a\_(bc).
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
  assert.equal(texText('a\\_{bc}'), 'a\\_bc');
  assert.equal(texText('x\\^2'), 'x\\^2');
});

test('other control symbols and scripts after them keep their place', () => {
  assert.equal(texText('100\\%'), '100\\%');
  assert.equal(texText('a\\,b'), 'a\\,b');
  assert.equal(texText('a \\\\ b'), 'a \\\\ b');
  assert.equal(texText('\\}^2'), '\\}²');
  assert.equal(texText('x\\'), 'x\\');
});

test('a control space after ^ or _ keeps its white space', () => {
  assert.equal(texText('x^\\ y'), 'x^\\ y');
  assert.equal(texText('x_\\ alpha'), 'x_\\ alpha');
  assert.equal(plain('x^\\ y'), 'x^\\ y\n');
  assert.equal(texText('x^\\\ty'), 'x^\\\ty');
  assert.equal(texText('x_\\\ny'), 'x_\\\ny');
  assert.equal(texText('x^{a\\ b}'), 'x^(a\\ b)');
});
