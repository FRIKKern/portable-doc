// SPDX-License-Identifier: Apache-2.0
// toDocBook writes a strike as <emphasis role="strikethrough"> and an underline as <emphasis role="underline">.
// DocBook import read both as italic, so a struck or underlined word came back as an italic one. A strike reads
// back as a strike, an underline as its words, and a plain <emphasis> is still italic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDocBook, toDocBook } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const read = (xml) => fromDocBook(`<article><para>${xml}</para></article>`).doc.blocks[0].content;
const s = (...children) => ({ type: 'strikethrough', children });
const txt = (value) => ({ type: 'text', value });

test('a strike toDocBook writes reads back as a strike, not as italic', () => {
  const xml = toDocBook({ blocks: [p(t('was '), t('old', ['strike']), t(' now'))] });
  assert.match(xml, /<emphasis role="strikethrough">old<\/emphasis>/);
  assert.deepEqual(fromDocBook(xml).doc.blocks, [{ type: 'paragraph', content: [txt('was '), s(txt('old')), txt(' now')] }]);
});

test('an underline toDocBook writes reads back as its words, not as italic', () => {
  const xml = toDocBook({ blocks: [p(t('a '), t('key', ['underline']), t(' word'))] });
  assert.match(xml, /<emphasis role="underline">key<\/emphasis>/);
  assert.deepEqual(fromDocBook(xml).doc.blocks, [{ type: 'paragraph', content: [txt('a key word')] }]);
});

test('strike roles are read in any case and by their other names; plain emphasis stays italic, strong stays bold', () => {
  for (const role of ['strikethrough', 'Strikethrough', 'strike', 'line-through']) {
    assert.deepEqual(read(`<emphasis role="${role}">x</emphasis>`), [s(txt('x'))], role);
  }
  assert.deepEqual(read('<emphasis>x</emphasis>'), [{ type: 'em', children: [txt('x')] }]);
  assert.deepEqual(read('<emphasis role="strong">x</emphasis>'), [{ type: 'strong', children: [txt('x')] }]);
  assert.deepEqual(read('<emphasis role="underline">x</emphasis> y'), [txt('x y')]);
});

test('struck text holding Markdown marks, ~ or *, and strikes side by side or nested, read back as written', () => {
  assert.deepEqual(read('<emphasis role="strikethrough">a~b*c</emphasis>'), [s(txt('a~b*c'))]);
  assert.deepEqual(read('<emphasis role="strikethrough">~</emphasis>'), [s(txt('~'))]);
  // Side by side: one run, so ~~a~~~~b~~ never forms.
  assert.deepEqual(read('<emphasis role="strikethrough">a</emphasis><emphasis role="strikethrough">b</emphasis>'), [s(txt('ab'))]);
  // A strike in a strike is its words: ~~~~a~~~~ would read as nothing marked.
  assert.deepEqual(read('<emphasis role="strikethrough"><emphasis role="strikethrough">a</emphasis></emphasis>'), [s(txt('a'))]);
  assert.deepEqual(read('<emphasis role="strikethrough">x <emphasis role="strikethrough">a</emphasis><emphasis role="strikethrough">b</emphasis> y</emphasis>'), [s(txt('x ab y'))]);
  // Marks inside and around a strike keep their shape.
  assert.deepEqual(read('<emphasis role="strong"><emphasis role="strikethrough">a</emphasis></emphasis>'), [{ type: 'strong', children: [s(txt('a'))] }]);
  assert.deepEqual(read('<emphasis role="strikethrough">a <emphasis>b</emphasis></emphasis>'), [s(txt('a '), { type: 'em', children: [txt('b')] })]);
  // A strike right after one inside another still gets its marker once the inner one closes.
  assert.deepEqual(read('<emphasis role="strikethrough"><emphasis role="strikethrough">a</emphasis></emphasis> and <emphasis role="strikethrough">b</emphasis>'), [s(txt('a')), txt(' and '), s(txt('b'))]);
});

test('a doc of struck, underlined and plain words round-trips through toDocBook and fromDocBook', () => {
  const doc = { blocks: [p(t('keep '), t('drop', ['strike']), t(' and '), t('under', ['underline']), t(' and '), t('lean', ['italic']), t(' and '), t('loud', ['bold', 'strike']))] };
  const back = fromDocBook(toDocBook(doc)).doc.blocks[0].content;
  assert.deepEqual(back, [txt('keep '), s(txt('drop')), txt(' and under and '), { type: 'em', children: [txt('lean')] }, txt(' and '), { type: 'strong', children: [s(txt('loud'))] }]);
});

test('many nested and side-by-side strikes read in linear time', () => {
  const n = 2_000;
  const nested = `${'<emphasis role="strikethrough">'.repeat(20)}x${'</emphasis>'.repeat(20)} `.repeat(n / 10);
  const side = '<emphasis role="strikethrough">a</emphasis>'.repeat(n * 10);
  const a = underBudget(2000, () => read(nested));
  assert.equal(a.filter((k) => k.type === 'strikethrough').length, n / 10);
  const b = underBudget(2000, () => read(side));
  assert.deepEqual(b, [s(txt('a'.repeat(n * 10)))]);
});
