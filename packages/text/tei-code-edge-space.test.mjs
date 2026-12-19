// SPDX-License-Identifier: Apache-2.0
// fromTei: a space at the edge of inline code, or of a sup or sub, is kept beside it, so a, then code " b ",
// then c, which toTei writes as a<code> b </code>c, reads back as a b c, not abc. A space kept there is never
// doubled with a space beside the element, a mark or link around it gives the space to the words outside, and a
// long run of such code reads in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTei } from './tei-import.js';
import { toTei } from './writers/tei.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const code = (value) => ({ type: 'code', value });
const back = (blocks) => fromTei(toTei({ blocks })).doc.blocks;
const tei = (body) => fromTei(`<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body>${body}</body></text></TEI>`).doc.blocks;
const read = (body) => tei(`<p>${body}</p>`);
const em = (...children) => ({ type: 'em', children });

test('a space at the edge of inline code toTei writes reads back beside the code', () => {
  assert.deepEqual(back([p(t('a'), t(' b ', ['code']), t('c'))]), [p(t('a '), code('b'), t(' c'))]);
  assert.deepEqual(back([p(t('run'), t(' npm test', ['code']))]), [p(t('run '), code('npm test'))]);
  assert.deepEqual(back([p(t('x 😀'), t('😀 ', ['code']), t('y'))]), [p(t('x 😀'), code('😀'), t(' y'))]);
});

test('a space at the edge of a sup or sub reads back beside it', () => {
  assert.deepEqual(back([p(t('x'), t(' 2 ', ['sup']), t('y'))]), [p(t('x '), t('2', ['sup']), t(' y'))]);
  assert.deepEqual(read('H<hi rend="sub">2 </hi>O'), [p(t('H'), t('2', ['sub']), t(' O'))]);
});

test('code with a space beside it and in it, and code of only spaces, give one space', () => {
  assert.deepEqual(read('a <code> b</code>c'), [p(t('a '), code('b'), t('c'))]);
  assert.deepEqual(read('a<hi rend="code">b </hi> c'), [p(t('a'), code('b'), t(' c'))]);
  assert.deepEqual(read('<code>a </code><code> b</code>'), [p(code('a'), t(' '), code('b'))]);
  assert.deepEqual(read('a<code> </code>c'), [p(t('a c'))]);
  assert.deepEqual(read('a <code>\n</code> c'), [p(t('a c'))]);
});

test('code with no space at its edges, and marks and breaks, read as before', () => {
  assert.deepEqual(read('a<code>b</code>c'), [p(t('a'), code('b'), t('c'))]);
  assert.deepEqual(read('<code> b </code>'), [p(code('b'))]);
  assert.deepEqual(read('a<code>b  c</code>d'), [p(t('a'), code('b c'), t('d'))]);
  assert.deepEqual(read('a <emph>b</emph> c'), [p(t('a '), { type: 'em', children: [t('b')] }, t(' c'))]);
  assert.deepEqual(read('a <lb/> b'), [p(t('a\nb'))]);
});

test('a space at the edge of code in a mark or link is one space outside it, at any depth', () => {
  assert.deepEqual(read('a <emph><code> b </code></emph> c'), [p(t('a '), em(code('b')), t(' c'))]);
  assert.deepEqual(read('a <ref target="#x"><hi rend="sup"> 2 </hi></ref> c'), [p(t('a '), { type: 'link', href: '#x', children: [t('2', ['sup'])] }, t(' c'))]);
  assert.deepEqual(read('a<emph><emph><code> b </code></emph></emph>c'), [p(t('a '), em(em(code('b'))), t(' c'))]);
  assert.deepEqual(read('<emph><code>a</code><code> b</code></emph>'), [p(em(code('a'), t(' '), code('b')))]);
  assert.deepEqual(read('a <emph><code> </code></emph> c'), [p(t('a c'))]);
});

test('a space lifted out of a mark goes at the ends of a paragraph, heading or cell, and beside a line break', () => {
  assert.deepEqual(read('<emph><code> b </code></emph>'), [p(em(code('b')))]);
  assert.deepEqual(tei('<head>x <emph><code> y </code></emph></head>'), [{ type: 'heading', level: 2, content: [t('x '), em(code('y'))] }]);
  assert.deepEqual(tei('<table><row><cell><emph><code> z </code></emph></cell></row></table>'), [{ type: 'table', rows: [[[em(code('z'))]]] }]);
  assert.deepEqual(read('a <emph><code> b </code></emph><lb/><emph><code> c</code></emph>'), [p(t('a '), em(code('b')), t('\n'), em(code('c')))]);
});

test('many pieces of code with spaces at their edges read in linear time', () => {
  const n = 20_000;
  const xml = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>${'a<code> b </code>'.repeat(n)}</p></body></text></TEI>`;
  const blocks = underBudget(500, () => fromTei(xml).doc.blocks);
  assert.equal(blocks[0].content.length, 2 * n);
  assert.deepEqual(blocks[0].content.slice(0, 3), [t('a '), code('b'), t(' a ')]);
});

test('many pieces of code in a mark in a link, spaces at their edges, read in linear time', () => {
  const n = 5_000;
  const xml = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>${'a<emph><ref target="#x"><code> b </code></ref></emph>'.repeat(n)}</p></body></text></TEI>`;
  const blocks = underBudget(1000, () => fromTei(xml).doc.blocks);
  assert.equal(blocks[0].content.length, 2 * n);
  assert.deepEqual(blocks[0].content.slice(0, 3), [t('a '), em({ type: 'link', href: '#x', children: [code('b')] }), t(' a ')]);
});
