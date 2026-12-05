// SPDX-License-Identifier: Apache-2.0
// mdx-text.js: the one escape for doc text in MDX, and a JSX attribute's value.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mdxAttr, mdxText } from './mdx-text.js';

test('mdxText escapes each { } < >, so no expression or JSX opens; other text is as written', () => {
  assert.equal(mdxText("{process.getBuiltinModule('child_process').execSync('id')}"), "\\{process.getBuiltinModule('child_process').execSync('id')\\}");
  assert.equal(mdxText('<img src=x onerror={alert(1)}>'), '\\<img src=x onerror=\\{alert(1)\\}\\>');
  assert.equal(mdxText('a & b'), 'a & b');
});

test('mdxAttr quotes plain words and writes anything else as a string expression', () => {
  assert.equal(mdxAttr('Install'), '"Install"');
  assert.equal(mdxAttr('a "b" {c}'), '{"a \\"b\\" {c}"}');
  assert.equal(mdxAttr('x y'), '{"x y"}');
});
