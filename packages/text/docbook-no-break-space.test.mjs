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
