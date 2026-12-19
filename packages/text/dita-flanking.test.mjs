// SPDX-License-Identifier: Apache-2.0
// DITA import reads its inline elements through one line of Markdown, where a * or ~ run is a marker only
// where it flanks its words. A mark whose words start or end in punctuation, with a word beside it, and a
// mark beside another, as toDita writes them, read back marked: never as words holding * or ~.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDita, toDita } from './index.js';

const read = (p) => fromDita(`<topic id="t"><title>T</title><body><p>${p}</p></body></topic>`).doc.blocks.at(-1).content;
const words = (value) => [{ type: 'text', value }];
const text = (value) => ({ type: 'text', value });
const em = (value) => ({ type: 'em', children: words(value) });
const strong = (value) => ({ type: 'strong', children: words(value) });

test('a mark whose words start with punctuation, after a word, opens there: a<i>.b</i> is a then italic .b', () => {
  assert.deepEqual(read('a<i>.b</i>'), [text('a'), em('.b')]);
  assert.deepEqual(read('x<b>(y)</b>'), [text('x'), strong('(y)')]);
  assert.deepEqual(read('é<line-through>“z”</line-through>'), [text('é'), { type: 'strikethrough', children: words('“z”') }]);
  // A bold run opening on a strike that opens on punctuation: the word before both is the one written so.
  assert.deepEqual(read('x<b><line-through>.y</line-through></b>'), [text('x'), { type: 'strong', children: [{ type: 'strikethrough', children: words('.y') }] }]);
});

test('a mark whose words end with punctuation, before a word, closes there: <i>a.</i>b is italic a. then b', () => {
  assert.deepEqual(read('<i>a.</i>b'), [em('a.'), text('b')]);
  assert.deepEqual(read('<b>said:</b>yes'), [strong('said:'), text('yes')]);
  assert.deepEqual(read('<i>end😀</i>2'), [em('end😀'), text('2')]);
});

test('a mark beside another, a word and punctuation where they meet, reads as both: <b>é</b><i>😀</i>', () => {
  assert.deepEqual(read('<b>é</b><i>😀</i>'), [strong('é'), em('😀')]);
  assert.deepEqual(read('<b>.</b><i>a</i>'), [strong('.'), em('a')]);
  assert.deepEqual(read('<i>a</i><b>!</b>'), [em('a'), strong('!')]);
  // Letters on both sides, or punctuation on both, already read back, and are written as they were.
  assert.deepEqual(read('<b>a</b><i>b</i>'), [strong('a'), em('b')]);
  assert.deepEqual(read('<b>.</b><i>,</i>'), [strong('.'), em(',')]);
});

test('a supplementary character beside a run is read whole: a letter outside the BMP is written as one reference', () => {
  // U+1D400 MATHEMATICAL BOLD CAPITAL A is a letter, two UTF-16 units: half of it is never written alone.
  assert.deepEqual(read('\u{1D400}<i>.b</i>'), [text('\u{1D400}'), em('.b')]);
  assert.deepEqual(read('<i>b.</i>\u{1D400}'), [em('b.'), text('\u{1D400}')]);
});

test('the file\'s own & and ; stay its words: a character reference in the text is never read as one', () => {
  assert.deepEqual(read('&amp;#97;<i>.b</i>'), [text('&#97;'), em('.b')]);
  assert.deepEqual(read('a<i>.&amp;#98;</i>c'), [text('a'), em('.&#98;'), text('c')]);
});

test('toDita then fromDita keeps marks whose words start or end in punctuation, beside words and beside other marks', () => {
  const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
  const blocks = [
    { type: 'paragraph', content: [t('Run '), t('pd'), t('.go', ['italic']), t(' then '), t('done.', ['bold']), t('ok'), t(' and '), t('é', ['bold']), t('😀', ['italic']), t(' or '), t('x'), t('(y)', ['strike']), t('z')] },
  ];
  const { doc } = fromDita(toDita({ title: 'Flanks', blocks }));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.at(-1).content, [
    text('Run pd'),
    em('.go'),
    text(' then '),
    strong('done.'),
    text('ok and '),
    strong('é'),
    em('😀'),
    text(' or x'),
    { type: 'strikethrough', children: words('(y)') },
    text('z'),
  ]);
});

test('10,000 marks beside words and beside each other are read in linear time, each one marked', () => {
  // 10,000, not 50,000: the Markdown reader's own cost grows faster than linear in the marks one paragraph holds,
  // whatever writes them; at this size the reader takes what it takes for marks with letters on both sides.
  const n = 10_000;
  const content = underBudget(400, () => read('a<i>.b</i><b>c.</b>d'.repeat(n / 2)));
  assert.ok(validate({ title: 'T', blocks: [{ type: 'paragraph', content }] }).ok);
  assert.equal(content.filter((k) => k.type === 'em').length, n / 2);
  assert.equal(content.filter((k) => k.type === 'strong').length, n / 2);
  assert.equal(JSON.stringify(content).includes('*'), false, 'no * read as words');
});

test('a 1 MB word beside a run is read in linear time, the word written once', () => {
  const word = 'w'.repeat(1_000_000);
  const content = underBudget(800, () => read(`${word}<i>.b</i>${word}<b>c.</b>${word}`));
  assert.deepEqual(content, [text(word), em('.b'), text(word), strong('c.'), text(word)]);
});
