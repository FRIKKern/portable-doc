// SPDX-License-Identifier: Apache-2.0
// fromDocBook: a bold or italic whose words open or close on punctuation, with a letter or digit just outside it
// (bold / then a, italic x then ?), reads back marked. Written as **/**a on the way through Markdown it was no
// mark and came back as the words **/**a; it is written <strong>/</strong>a, which pairs wherever it stands.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDocBook, toDocBook } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const text = (value) => ({ type: 'text', value });
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const p = (...content) => ({ type: 'paragraph', content });
const back = (...content) => fromDocBook(toDocBook({ blocks: [p(...content)] })).doc.blocks[0].content;
const para = (inner) =>
  `<?xml version="1.0"?>\n<article xmlns="http://docbook.org/ns/docbook" xmlns:xlink="http://www.w3.org/1999/xlink" version="5.0"><para>${inner}</para></article>`;

test('bold words ending in punctuation, then a letter, read back bold', () => {
  assert.deepEqual(back(t('/', ['bold']), t('a')), [strong(text('/')), text('a')]);
  assert.deepEqual(back(t('x'), t('a!', ['bold']), t('b')), [text('x'), strong(text('a!')), text('b')]);
});

test('italic words opening on punctuation, after a letter, read back italic', () => {
  assert.deepEqual(back(t('x'), t('?y', ['italic']), t('z')), [text('x'), em(text('?y')), text('z')]);
  assert.deepEqual(back(t('9'), t('*/', ['italic'])), [text('9'), em(text('*/'))]);
});

test('an emoji or a backslash at a mark edge beside a letter reads back marked, the code point whole', () => {
  assert.deepEqual(back(t('a'), t('😀', ['bold']), t('b')), [text('a'), strong(text('😀')), text('b')]);
  assert.deepEqual(back(t('a'), t('\\', ['italic']), t('b')), [text('a'), em(text('\\')), text('b')]);
});

test('a mark round code or a link, beside letters, reads back marked', () => {
  assert.deepEqual(fromDocBook(para('a<emphasis role="strong"><literal>x</literal></emphasis>b')).doc.blocks[0].content, [
    text('a'),
    strong({ type: 'code', value: 'x' }),
    text('b'),
  ]);
  const linked = fromDocBook(para('a<emphasis><link xlink:href="https://e.x/a">w</link></emphasis>b')).doc.blocks[0].content;
  assert.deepEqual(linked, [text('a'), em({ type: 'link', href: 'https://e.x/a', children: [text('w')] }), text('b')]);
});

test('marks of plain words keep their ** and * form', () => {
  assert.deepEqual(back(t('a'), t('b', ['bold']), t('c'), t('d', ['italic'])), [text('a'), strong(text('b')), text('c'), em(text('d'))]);
});

test('many punctuation-edged marks between letters read back in linear time', () => {
  const inner = 'a<emphasis role="strong">/</emphasis>'.repeat(20_000) + 'a';
  const content = underBudget(1000, () => fromDocBook(para(inner)).doc.blocks[0].content);
  assert.equal(content.filter((n) => n.type === 'strong').length, 20_000);
});

test('spaces at the edges of a bold or italic stay as spaces beside it', () => {
  const read = (inner) => fromDocBook(para(inner)).doc.blocks[0].content;
  assert.deepEqual(read('a<emphasis role="strong"> / </emphasis>b'), [text('a '), strong(text('/')), text(' b')]);
  assert.deepEqual(read('a<emphasis> / </emphasis>b'), [text('a '), em(text('/')), text(' b')]);
  assert.deepEqual(read('a<emphasis role="strong"> x</emphasis><emphasis role="strong">y </emphasis>b'), [text('a '), strong(text('xy')), text(' b')]);
});

test('many space-edged marks between letters read back in linear time', () => {
  const inner = 'a<emphasis role="strong"> / </emphasis>'.repeat(20_000) + 'a';
  const content = underBudget(1000, () => fromDocBook(para(inner)).doc.blocks[0].content);
  assert.equal(content.filter((n) => n.type === 'strong').length, 20_000);
});
