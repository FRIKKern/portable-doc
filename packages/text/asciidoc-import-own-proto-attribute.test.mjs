// SPDX-License-Identifier: Apache-2.0
// An AsciiDoc attribute entry named __proto__ is kept under meta as its own key, like any other entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromAsciiDoc } from './asciidoc-import.js';

test('an attribute entry :__proto__: is its own meta key, beside the others', () => {
  const { doc } = fromAsciiDoc(':__proto__: x\n:a: b\n\n= T\n\nhi\n');
  assert.ok(Object.hasOwn(doc.meta, '__proto__'));
  assert.equal(Object.getOwnPropertyDescriptor(doc.meta, '__proto__').value, 'x');
  assert.equal(doc.meta.a, 'b');
  assert.equal(Object.getPrototypeOf(doc.meta), Object.prototype);
  assert.deepEqual(Object.keys(doc.meta), ['__proto__', 'a']);
});

test('a doc whose only entry is :__proto__: still has meta', () => {
  const { doc } = fromAsciiDoc(':__proto__: x\n\nhi\n');
  assert.deepEqual(JSON.parse(JSON.stringify(doc)).meta, JSON.parse('{"__proto__":"x"}'));
});

test(':__proto__!: unsets it again, and constructor and toString stay plain keys', () => {
  const { doc } = fromAsciiDoc(':__proto__: x\n:constructor: c\n:toString: s\n:__proto__!:\n\nhi\n');
  assert.ok(!Object.hasOwn(doc.meta, '__proto__'));
  assert.deepEqual({ ...doc.meta }, { constructor: 'c', toString: 's' });
});

test('an author line and an entry under the title are both still meta', () => {
  const { doc } = fromAsciiDoc('= T\nAda Lovelace <ada@example.com>\n:revnumber: 2\n\nhi\n');
  assert.deepEqual({ ...doc.meta }, { revnumber: '2', author: 'Ada Lovelace' });
});
