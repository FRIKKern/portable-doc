// SPDX-License-Identifier: Apache-2.0
// fromDocBook: a no-break space (U+00A0) is a character of the text, not XML whitespace (only space, tab, CR
// and LF are). It was collapsed and trimmed as JavaScript's \s and trim() do, so 1 000 kr came back with an
// ordinary space, and one at a bold's edge was moved out of the bold as a plain space.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromDocBook, toDocBook } from './index.js';

const NBSP = ' ';
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const text = (value) => ({ type: 'text', value });
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const back = (...content) => fromDocBook(toDocBook({ blocks: [{ type: 'paragraph', content }] })).doc.blocks[0].content;
const para = (inner) => `<?xml version="1.0"?>\n<article xmlns="http://docbook.org/ns/docbook" version="5.0"><para>${inner}</para></article>`;

test('a no-break space between words reads back as a no-break space', () => {
  assert.deepEqual(back(t(`1${NBSP}000${NBSP}kr`)), [text(`1${NBSP}000${NBSP}kr`)]);
  assert.deepEqual(fromDocBook(para(`a&#160;b`)).doc.blocks[0].content, [text(`a${NBSP}b`)]);
});

test('a no-break space inside a bold, an italic or inline code is kept there', () => {
  assert.deepEqual(back(t('x '), t(`a${NBSP}b`, ['bold'])), [text('x '), strong(text(`a${NBSP}b`))]);
  assert.deepEqual(back(t('x '), t(`a${NBSP}b`, ['italic'])), [text('x '), em(text(`a${NBSP}b`))]);
  assert.deepEqual(back(t('x '), t(`a${NBSP}b`, ['code'])), [text('x '), { type: 'code', value: `a${NBSP}b` }]);
});

test('a no-break space at a bold edge stays inside the bold, not moved out as a plain space', () => {
  assert.deepEqual(back(t('x'), t(`${NBSP}y`, ['bold'])), [text('x'), strong(text(`${NBSP}y`))]);
});

test('ordinary XML whitespace still collapses to one space and is trimmed', () => {
  assert.deepEqual(fromDocBook(para(' a \n\t b ')).doc.blocks[0].content, [text('a b')]);
});

// External DocBook with a no-break space at an edge, where Markdown trims it on the way through.
const art = (inner) => `<?xml version="1.0"?>\n<article xmlns="http://docbook.org/ns/docbook" version="5.0">${inner}</article>`;
const read = (inner) => fromDocBook(art(inner)).doc.blocks;
const bold = (value) => ({ type: 'paragraph', content: [strong(text(value))] });

test('a footnote whose words open or close on a no-break space keeps its words, as a note', () => {
  assert.deepEqual(read('<para>x<footnote><para>&#160;ab&#160;</para></footnote></para>').at(-1), { type: 'footnote', notes: [{ text: 'ab' }] });
  const blocks = read('<para>x<footnote><para>&#160;ab cd</para></footnote></para>');
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[1], { type: 'footnote', notes: [{ text: 'ab cd' }] });
});

test('a title or term with a no-break space at an edge reads back bold or italic, never as ** or * words', () => {
  assert.deepEqual(read('<formalpara><title>ab&#160;</title><para>t</para></formalpara>')[0], bold(`ab${NBSP}`));
  assert.deepEqual(read('<itemizedlist><title>&#160;L</title><listitem><para>i</para></listitem></itemizedlist>')[0], bold(`${NBSP}L`));
  assert.deepEqual(read('<table><title>T&#160;</title><tgroup><tbody><row><entry>c</entry></row></tbody></tgroup></table>')[0], bold(`T${NBSP}`));
  const term = read('<variablelist><varlistentry><term>t&#160;</term><listitem><para>d</para></listitem></varlistentry></variablelist>')[0];
  assert.deepEqual(term.items[0][0], strong(text(`t${NBSP}`)));
  const fig = read('<figure><title>F&#160;</title><mediaobject><imageobject><imagedata fileref="a.png"/></imageobject></mediaobject></figure>');
  assert.deepEqual(fig[1], { type: 'paragraph', content: [em(text(`F${NBSP}`))] });
});

test('a checklist item holding only a no-break space keeps its list, as an empty checked item', () => {
  assert.deepEqual(read('<itemizedlist role="checklist"><listitem role="checked"><para>&#160;</para></listitem></itemizedlist>'), [
    { type: 'list', ordered: false, task: true, items: [{ content: [], checked: true }] },
  ]);
});

test('a no-break space at the edge of a paragraph or a table cell is kept', () => {
  assert.deepEqual(read('<para>&#160;a&#160;</para>')[0].content, [text(`${NBSP}a${NBSP}`)]);
  assert.deepEqual(read('<table><tgroup><tbody><row><entry>&#160;c</entry></row></tbody></tgroup></table>')[0].head, [[text(`${NBSP}c`)]]);
});
