// SPDX-License-Identifier: Apache-2.0
// fromTei: a space at the edge of inline code, or of a sup or sub, is kept beside it, so a, then code " b ",
// then c, which toTei writes as a<code> b </code>c, reads back as a b c, not abc. A space kept there is never
// doubled with a space beside the element, and a long run of such code reads in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTei } from './tei-import.js';
import { toTei } from './writers/tei.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const code = (value) => ({ type: 'code', value });
const back = (blocks) => fromTei(toTei({ blocks })).doc.blocks;
const read = (body) => fromTei(`<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>${body}</p></body></text></TEI>`).doc.blocks;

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

test('many pieces of code with spaces at their edges read in linear time', () => {
  const n = 20_000;
  const xml = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>${'a<code> b </code>'.repeat(n)}</p></body></text></TEI>`;
  const blocks = underBudget(500, () => fromTei(xml).doc.blocks);
  assert.equal(blocks[0].content.length, 2 * n);
  assert.deepEqual(blocks[0].content.slice(0, 3), [t('a '), code('b'), t(' a ')]);
});
