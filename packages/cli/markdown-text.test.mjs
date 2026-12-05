// SPDX-License-Identifier: Apache-2.0
// markdown-text.js: the one escape for doc text in the lsp's Markdown hovers, and the code span that holds any text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownCode, markdownText } from './markdown-text.js';

// What a Markdown renderer would read as markup in `s` once each backslash escape is taken out.
const markup = (s) => s.replace(/\\[\\`*_{}[\]()#+!|<>~:.]/g, '');

test('markdownText escapes what starts an image, a link, HTML, code or emphasis; plain words stay as they are', () => {
  for (const s of ['![x](https://example.com/p.png)', '[Revert](command:x)', '<img src=https://example.com/p.png>', '<script>alert(1)</script>', '`code`', '**bold** _it_ ~~gone~~', '# heading', '{process.exit()}', '\\![x](y)']) {
    assert.doesNotMatch(markup(markdownText(s)), /[`*_{}[\]()#+!|<>~]|\\/, `${s} -> ${markdownText(s)}`);
  }
  assert.equal(markdownText('Approved by legal, 2026-11-30.'), 'Approved by legal, 2026-11-30.');
  assert.equal(markdownText('\\![x]'), '\\\\\\!\\[x\\]');
});

test('markdownText keeps a bare address from being linked', () => {
  assert.equal(markdownText('see https://x.example/p.png and WWW.y.example'), 'see https\\://x.example/p.png and WWW\\.y.example');
});

test('markdownCode is one code span whatever backticks the text holds', () => {
  assert.equal(markdownCode('200'), '`200`');
  assert.equal(markdownCode('a`b'), '``a`b``');
  assert.equal(markdownCode('`x` ![i](https://example.com/p.png) `'), '`` `x` ![i](https://example.com/p.png) ` ``');
  assert.equal(markdownCode('one\ntwo'), '`one two`');
});
