// SPDX-License-Identifier: Apache-2.0
// fromBruno reads a body's kind only from its own tables, so a body named like an inherited member
// (constructor, toString) is read as any other kind: no function for its lang, and its block kept.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromBruno } from './bruno-import.js';

const codes = (doc) => doc.blocks.filter((b) => b.type === 'code');

test('a body:constructor block is code with no lang, not the Object function as its lang', () => {
  const { doc } = fromBruno('get {\n  url: https://x.test/a\n}\n\nbody:constructor {\n  hello\n}\n');
  const [code] = codes(doc);
  assert.equal(code.value, 'hello');
  assert.equal(Object.hasOwn(code, 'lang'), false);
  assert.equal(validate(doc).ok, true);
});

test('a method naming body: toString keeps its body:toString block', () => {
  const { doc } = fromBruno('post {\n  url: https://x.test/a\n  body: toString\n}\n\nbody:toString {\n  hello\n}\n');
  assert.deepEqual(codes(doc).map((b) => b.value), ['hello']);
  assert.equal(validate(doc).ok, true);
});

test('the form kinds still map to their blocks', () => {
  const { doc } = fromBruno('post {\n  url: https://x.test/a\n  body: formUrlEncoded\n}\n\nbody:form-urlencoded {\n  a: 1\n}\n\nbody:json {\n  {}\n}\n');
  assert.equal(codes(doc).length, 0);
  assert.ok(doc.blocks.some((b) => b.type === 'table'));
});
