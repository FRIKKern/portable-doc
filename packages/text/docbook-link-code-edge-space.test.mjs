// SPDX-License-Identifier: Apache-2.0
// DocBook import: a space at the edge of a link's or inline code's words stays beside it, as it does for a bold, so
// a, a link to " b " and c reads back as a b c, not abc, and <literal> b </literal> between a and c reads a b c.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDocBook, toDocBook } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const text = (value) => ({ type: 'text', value });
const link = (href, ...children) => ({ type: 'link', href, children });
const code = (value) => ({ type: 'code', value });
const strong = (...children) => ({ type: 'strong', children });
const para = (inner) => `<article xmlns="http://docbook.org/ns/docbook" xmlns:xlink="http://www.w3.org/1999/xlink" version="5.0"><para>${inner}</para></article>`;
const read = (inner) => fromDocBook(para(inner)).doc.blocks[0].content;
const round = (content) => fromDocBook(toDocBook({ blocks: [{ type: 'paragraph', content }] })).doc.blocks[0].content;
const L = (href) => ({ type: 'link', href });

test('a link toDocBook writes with spaces at its edges reads back with them beside it', () => {
  assert.deepEqual(round([t('a'), t(' b ', [L('https://example.com/x')]), t('c')]), [text('a '), link('https://example.com/x', text('b')), text(' c')]);
  assert.deepEqual(round([t('a'), t(' b', [L('https://example.com/x')]), t('c')]), [text('a '), link('https://example.com/x', text('b')), text('c')]);
  assert.deepEqual(round([t('a'), t('b ', [L('https://example.com/x')]), t('c')]), [text('a'), link('https://example.com/x', text('b')), text(' c')]);
});

test('inline code toDocBook writes with spaces at its edges reads back with them beside it', () => {
  assert.deepEqual(round([t('a'), t(' b ', ['code']), t('c')]), [text('a '), code('b'), text(' c')]);
  assert.deepEqual(read('a<literal> b</literal><literal>c </literal>d'), [text('a '), code('bc'), text(' d')]);
  assert.deepEqual(read('a<literal> </literal>b'), [text('a b')]);
});

test('a linkend link and a marked link keep their edge spaces too', () => {
  assert.deepEqual(read('<anchor xml:id="s"/>a<link linkend="s"> part </link>b'), [text('a '), link('#s', text('part')), text(' b')]);
  assert.deepEqual(read('a<link xlink:href="https://e.com"> <emphasis role="strong">b</emphasis> </link>c'), [text('a '), link('https://e.com', strong(text('b'))), text(' c')]);
});

test('links and code with no edge spaces, and emoji, read back as before', () => {
  assert.deepEqual(round([t('see '), t('😀 x', [L('https://e.com/a?b=1&c=2')]), t(' end')]), [text('see '), link('https://e.com/a?b=1&c=2', text('😀 x')), text(' end')]);
  assert.deepEqual(round([t('a '), t('b', ['code']), t(' c')]), [text('a '), code('b'), text(' c')]);
  assert.deepEqual(read('<link xlink:href="https://e.com"/>'), [link('https://e.com', text('https://e.com'))]);
});

test('many edge-spaced links and code spans read in linear time', () => {
  const inner = 'a<link xlink:href="https://e.com"> b </link>c<literal> d </literal>'.repeat(10_000);
  const content = underBudget(500, () => fromDocBook(para(inner)).doc.blocks[0].content);
  assert.equal(content.filter((n) => n.type === 'link').length, 10_000);
  assert.equal(content.filter((n) => n.type === 'code').length, 10_000);
});
