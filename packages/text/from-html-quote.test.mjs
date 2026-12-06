// SPDX-License-Identifier: Apache-2.0
// readHtml keeps a quote's source: <blockquote cite> as cite, and a trailing <footer> or the
// <figure>'s <figcaption> as attribution, instead of a paragraph or quoted words of their own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (html) => {
  const out = readHtml(html);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, html);
  return out.blocks;
};
const SAID = { type: 'blockquote', content: [t('Ship small.')], cite: 'https://example.com/talk', attribution: 'Ada, Talk on shipping' };

test('a figure of a quote and its caption reads as one blockquote with cite and attribution', () => {
  const html = '<figure><blockquote cite="https://example.com/talk"><p>Ship small.</p></blockquote><figcaption>\u2014 Ada, <cite>Talk on shipping</cite></figcaption></figure>';
  assert.deepEqual(read(html), [SAID]);
});

test('a <footer> inside the blockquote reads the same', () => {
  const html = '<blockquote cite="https://example.com/talk">\n<p>Ship small.</p>\n<footer>-- Ada, <cite>Talk on shipping</cite></footer>\n</blockquote>';
  assert.deepEqual(read(html), [SAID]);
});

test('a blockquote with neither keeps no attribution, and a javascript: cite is dropped', () => {
  assert.deepEqual(read('<blockquote><p>Ship small.</p></blockquote>'), [{ type: 'blockquote', content: [t('Ship small.')] }]);
  assert.deepEqual(read('<blockquote cite="javascript:alert(1)"><p>Ship small.</p></blockquote>'), [{ type: 'blockquote', content: [t('Ship small.')] }]);
});

test('{ } < > in the quote and its source stay text', () => {
  const html = '<blockquote cite="https://example.com/a"><p>Use {x} &lt;b&gt;</p><footer>\u2014 &lt;i&gt;Ada{1}</footer></blockquote>';
  assert.deepEqual(read(html), [{ type: 'blockquote', content: [t('Use {x} <b>')], cite: 'https://example.com/a', attribution: '<i>Ada{1}' }]);
});

test('a figure with a caption but no quote words reads as before', () => {
  const blocks = read('<figure><blockquote><p> </p></blockquote><figcaption>Only a caption</figcaption></figure>');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('Only a caption')] }]);
});
