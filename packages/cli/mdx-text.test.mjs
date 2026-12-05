// SPDX-License-Identifier: Apache-2.0
// mdx-text.js: the one escape for doc text in MDX, and a JSX attribute's value.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mdxAttr, mdxCode, mdxText } from './mdx-text.js';
import { markdownUrl } from './markdown-text.js';
import { starlightAsset, starlightMdx } from './publish-starlight.js';

test('mdxText escapes each { } < >, so no expression or JSX opens; other text is as written', () => {
  assert.equal(mdxText("{process.getBuiltinModule('child_process').execSync('id')}"), "\\{process.getBuiltinModule('child_process').execSync('id')\\}");
  assert.equal(mdxText('<img src=x onerror={alert(1)}>'), '\\<img src=x onerror=\\{alert(1)\\}\\>');
  assert.equal(mdxText('a & b'), 'a & b');
});

test('mdxCode is a <code> element whose string no text around it, nor a table cell, can end', () => {
  assert.equal(mdxCode('a'), '<code>{"a"}</code>');
  const out = mdxCode('`x` \\|{process.exit()} </code>"}\r\n\u2028');
  assert.equal(out, '<code>{"\\u0060x\\u0060 \\\\\\u007c\\u007bprocess.exit()\\u007d \\u003c/code\\u003e\\"\\u007d\\r\\n\\u2028"}</code>');
  assert.doesNotMatch(out.slice('<code>{'.length, -'}</code>'.length), /[|<>{}`\r\n\u2028]/);
});

test('mdxAttr quotes plain words and writes anything else as a string expression', () => {
  assert.equal(mdxAttr('Install'), '"Install"');
  assert.equal(mdxAttr('a "b" {c}'), '{"a \\"b\\" {c}"}');
  assert.equal(mdxAttr('x\u2028y'), '{"x\u2028y"}');
});

test('mdxText escapes a backslash too, so \\{ never opens an expression', () => {
  assert.equal(mdxText('\\{alert(1)//}'), '\\\\\\{alert(1)//\\}');
});

test('publish --to starlight copies only image files: no .mkd, .mdown or other page Astro would build', () => {
  for (const rel of ['a.png', 'b/c.JPG', 'd.webp', 'e.svg']) assert.equal(starlightAsset(rel), true, rel);
  for (const rel of ['x.mkd', 'x.mkdn', 'x.mdown', 'x.mdwn', 'x.md', 'x.astro', 'x.html', 'x.mjs', 'x']) assert.equal(starlightAsset(rel), false, rel);
});

test('starlight front matter writes C1 controls, DEL and U+FFFE as escapes YAML reads', () => {
  const mdx = starlightMdx({ title: 'a\u0085b\u007f\ufffe', meta: { description: 'c\u009fd' }, blocks: [] }, 'a', 1);
  assert.doesNotMatch(mdx, /[\x7f-\x9f\ufffe]/);
  assert.match(mdx, /title: "a\\u0085b\\u007f\\ufffe"/);
});

test('markdownUrl percent-encodes what would end a hover link and start another', () => {
  assert.equal(markdownUrl('file:///d/a)[x](command:foo).json'), 'file:///d/a%29%5Bx%5D%28command:foo%29.json');
});
