// SPDX-License-Identifier: Apache-2.0
// toMarkua: a link or image address is written so a reader gets it back as it was. A reader unescapes an
// address and decodes its character references, so a \ in it, or an & that opens one (&amp; &#65; &#x41;),
// is led by a backslash; an & that opens none, as in ?a=1&b=2, stays as it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMarkua } from './markua.js';
import { fromMarkua } from './markua-import.js';

const linkDoc = (href) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: 'w' }] }] }] });
const hrefBack = (href) => fromMarkua(toMarkua(linkDoc(href))).doc.blocks[0].content[0].href;

test('an address with a named, decimal or hex character reference reads back as written', () => {
  for (const href of ['https://e.x/?a=1&amp;b=2', 'https://e.x/&copy;', 'https://e.x/&#65;', 'https://e.x/&#x41;', 'https://e.x/&#X41;']) {
    assert.equal(hrefBack(href), href);
  }
  assert.equal(toMarkua(linkDoc('https://e.x/?a=1&amp;b=2')), '[w](https://e.x/?a=1\\&amp;b=2)\n');
});

test('an address with a backslash reads back as written', () => {
  for (const href of ['https://e.x/a\\*b', 'https://e.x/a\\\\b', 'https://e.x/a\\b', 'https://e.x/a\\&amp;b']) {
    assert.equal(hrefBack(href), href);
  }
  assert.equal(toMarkua(linkDoc('https://e.x/a\\*b')), '[w](https://e.x/a\\\\*b)\n');
});

test('an & that opens no character reference is written as it was', () => {
  assert.equal(toMarkua(linkDoc('https://e.x/?a=1&b=2&c')), '[w](https://e.x/?a=1&b=2&c)\n');
  assert.equal(hrefBack('https://e.x/?a=1&b=2&c'), 'https://e.x/?a=1&b=2&c');
});

test('an image address with a character reference reads back as written', () => {
  const src = 'https://e.x/i.png?a=1&amp;b=2';
  const out = toMarkua({ blocks: [{ type: 'image', src, alt: 'a' }] });
  assert.equal(out, '{alt: "a"}\n![a](https://e.x/i.png?a=1\\&amp;b=2)\n');
});

test('an address of 100,000 & and \\ is written in linear time', () => {
  const href = `https://e.x/${'&amp;\\'.repeat(100_000)}`;
  const out = underBudget(1000, () => toMarkua(linkDoc(href)));
  assert.equal(out, `[w](https://e.x/${'\\&amp;\\\\'.repeat(100_000)})\n`);
});
