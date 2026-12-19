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

test('a strike or underline keeps the spaces at its edges: a b c stays three words', () => {
  assert.deepEqual(read('a<emphasis role="strike"> b </emphasis>c'), [txt('a '), s(txt('b')), txt(' c')]);
  assert.deepEqual(read('a<emphasis role="strikethrough"> b</emphasis>c'), [txt('a '), s(txt('b')), txt('c')]);
  assert.deepEqual(read('a<emphasis role="strikethrough">b </emphasis>c'), [txt('a'), s(txt('b')), txt(' c')]);
  assert.deepEqual(read('a<emphasis role="strike"> </emphasis>c'), [txt('a c')]);
  assert.deepEqual(read('a<emphasis role="underline"> b </emphasis>c'), [txt('a b c')]);
  assert.deepEqual(read('a<emphasis role="underline"> b</emphasis>c'), [txt('a bc')]);
});

test('a strike between a letter and punctuation, or holding only punctuation, is still a strike', () => {
  assert.deepEqual(read('a<emphasis role="strike">!</emphasis>b'), [txt('a'), s(txt('!')), txt('b')]);
  assert.deepEqual(read('a<emphasis role="strike">!x</emphasis>b'), [txt('a'), s(txt('!x')), txt('b')]);
  assert.deepEqual(read('a<emphasis role="strike">x.</emphasis>b'), [txt('a'), s(txt('x.')), txt('b')]);
  assert.deepEqual(read('a<emphasis role="strike">~</emphasis>b'), [txt('a'), s(txt('~')), txt('b')]);
  assert.deepEqual(read('a<emphasis role="strike"><emphasis>!</emphasis></emphasis>b'), [txt('a'), s({ type: 'em', children: [txt('!')] }), txt('b')]);
  // Words that look like the tag it is written as stay words.
  assert.deepEqual(read('<emphasis role="strike">&lt;del&gt;x&lt;/del&gt;</emphasis>'), [s(txt('<del>x</del>'))]);
  // In a link's words, a heading and a table cell too.
  assert.deepEqual(read('<link xlink:href="https://example.com/">a<emphasis role="strike">!</emphasis>b</link>'), [{ type: 'link', href: 'https://example.com/', children: [txt('a'), s(txt('!')), txt('b')] }]);
  const blocks = fromDocBook('<article><section><title>T<emphasis role="strike">!</emphasis>u</title><informaltable><tgroup><tbody><row><entry>a<emphasis role="strike">!</emphasis>b</entry></row></tbody></tgroup></informaltable></section></article>').doc.blocks;
  assert.deepEqual(blocks[0].content, [txt('T'), s(txt('!')), txt('u')]);
  assert.deepEqual(blocks[1].head[0], [txt('a'), s(txt('!')), txt('b')]);
});

test('code beside an underline or a strike inside a strike joins its code into one span, never a``b', () => {
  const code = (value) => ({ type: 'code', value });
  assert.deepEqual(read('<emphasis role="strike"><literal>a</literal><emphasis role="strike"><literal>b</literal></emphasis></emphasis>'), [s(code('ab'))]);
  assert.deepEqual(read('<literal>a</literal><emphasis role="underline"><literal>b</literal></emphasis>'), [code('ab')]);
  assert.deepEqual(read('<emphasis role="underline"><literal>a</literal></emphasis><literal>b</literal>'), [code('ab')]);
  assert.deepEqual(read('<emphasis role="strike"><emphasis role="underline"><literal>a</literal></emphasis><emphasis role="strike"><literal>b</literal></emphasis></emphasis>'), [s(code('ab'))]);
  assert.deepEqual(read('<emphasis role="strike">x</emphasis><emphasis role="underline"><emphasis role="strike">y</emphasis></emphasis>'), [s(txt('xy'))]);
});

test('underlines nested deep and many side by side read in linear time', () => {
  const deep = `${'<emphasis role="underline">'.repeat(20)}<literal>a</literal>${'</emphasis>'.repeat(20)}`.repeat(1_000);
  assert.deepEqual(underBudget(2000, () => read(deep)), [{ type: 'code', value: 'a'.repeat(1_000) }]);
  const side = '<emphasis role="strike">a <emphasis role="strike">!</emphasis> </emphasis>b'.repeat(5_000);
  const out = underBudget(2000, () => read(side));
  assert.equal(out.filter((k) => k.type === 'strikethrough').length, 5_000);
});

test('bold or italic round a strike, right beside a letter, keeps its mark: no stray * around the strike', () => {
  const b = (...children) => ({ type: 'strong', children });
  const i = (...children) => ({ type: 'em', children });
  const S = '<emphasis role="strikethrough">a</emphasis>';
  assert.deepEqual(read(`x<emphasis role="strong">${S}</emphasis>y`), [txt('x'), b(s(txt('a'))), txt('y')]);
  assert.deepEqual(read(`x<emphasis role="strong">${S}</emphasis>`), [txt('x'), b(s(txt('a')))]);
  assert.deepEqual(read(`<emphasis role="strong">${S}</emphasis>y`), [b(s(txt('a'))), txt('y')]);
  assert.deepEqual(read(`x<emphasis>${S}</emphasis>y`), [txt('x'), i(s(txt('a'))), txt('y')]);
  assert.deepEqual(read(`<emphasis>${S}</emphasis>y`), [i(s(txt('a'))), txt('y')]);
  // Bold, italic and strike nested in either order; a strike at one edge only; bold runs side by side.
  assert.deepEqual(read(`x<emphasis role="strong"><emphasis>${S}</emphasis></emphasis>y`), [txt('x'), b(i(s(txt('a')))), txt('y')]);
  assert.deepEqual(read(`x<emphasis><emphasis role="strong">${S}</emphasis> b</emphasis>y`), [txt('x'), i(b(s(txt('a'))), txt(' b')), txt('y')]);
  assert.deepEqual(read(`x<emphasis role="strong">b ${S}</emphasis>y`), [txt('x'), b(txt('b '), s(txt('a'))), txt('y')]);
  assert.deepEqual(read(`x<emphasis role="strong">b</emphasis><emphasis role="strong">${S}</emphasis>y`), [txt('x'), b(txt('b'), s(txt('a'))), txt('y')]);
  assert.deepEqual(read(`x<emphasis role="strikethrough"><emphasis role="strong">${S}</emphasis></emphasis>y`), [txt('x'), s(b(txt('a'))), txt('y')]);
  // Words ending in > keep their bold.
  assert.deepEqual(read('x<emphasis role="strong">a&gt;</emphasis>y'), [txt('x'), b(txt('a>')), txt('y')]);
});

test('re then bold struck do, as toDocBook writes it, round-trips', () => {
  const doc = { blocks: [p(t('re'), t('do', ['bold', 'strike']), t('ne'))] };
  const xml = toDocBook(doc);
  assert.match(xml, /re<emphasis role="strong"><emphasis role="strikethrough">do<\/emphasis><\/emphasis>ne/);
  assert.deepEqual(fromDocBook(xml).doc.blocks[0].content, [txt('re'), { type: 'strong', children: [s(txt('do'))] }, txt('ne')]);
  const em = fromDocBook(toDocBook({ blocks: [p(t('re'), t('do', ['italic', 'strike']), t('ne'))] })).doc.blocks[0].content;
  assert.deepEqual(em.map((k) => k.type), ['text', 'em', 'text']);
  assert.deepEqual(em[1].children, [s(txt('do'))]);
});
