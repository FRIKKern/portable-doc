// SPDX-License-Identifier: Apache-2.0
// DITA import reads its inline elements through one line of Markdown, where a * or ~ run is a marker only
// where it flanks its words. A mark whose words start or end in punctuation, with a word beside it, and a
// mark beside another, as toDita writes them, read back marked: never as words holding * or ~.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { flanked } from './dita-import.js';
import { fromDita, toDita } from './index.js';

const read = (p) => fromDita(`<topic id="t"><title>T</title><body><p>${p}</p></body></topic>`).doc.blocks.at(-1).content;
const words = (value) => [{ type: 'text', value }];
const text = (value) => ({ type: 'text', value });
const em = (value) => ({ type: 'em', children: words(value) });
const strong = (value) => ({ type: 'strong', children: words(value) });
/** The words of read-back inline nodes, in order. */
const valuesOf = (nodes) => nodes.map((n) => (typeof n.value === 'string' ? n.value : valuesOf(n.children ?? []))).join('');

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

test('a character the Markdown reader takes from no reference is kept as written: a control, a surrogate or a noncharacter is never U+FFFD', () => {
  // markdown-it reads &#N; of a C0 or C1 control, a lone surrogate or a noncharacter as U+FFFD, so none is
  // written so: it stays as it is, and the mark beside it reads as on a line that holds it.
  for (const c of ['\u0085', '\u0007', '\u007f', '\u009f', '﷐', '￾', '\u{1fffe}', '\u{10ffff}']) {
    for (const p of [`${c}<i>.b</i>`, `<i>b.</i>${c}`, `${c}<b>x</b><i>.y</i>`, `<b>.</b><i>y</i>${c}`]) {
      const content = read(p);
      const said = valuesOf(content);
      assert.equal(said.includes('�'), false, `${JSON.stringify(p)} keeps its characters, no U+FFFD: ${JSON.stringify(content)}`);
      assert.equal(said.split(c).length - 1, 1, `${JSON.stringify(p)} keeps U+${c.codePointAt(0).toString(16).toUpperCase()} once: ${JSON.stringify(content)}`);
    }
  }
});

test('a * or ~ of the words, written escaped, ends no run: x.* then b, and italic * then b, read as written', () => {
  assert.deepEqual(read('x.*<ph>b</ph>'), [text('x.*b')]);
  assert.deepEqual(read('x.~~<ph>b</ph>'), [text('x.~~b')]);
  assert.deepEqual(read('<i>*</i>b'), [em('*'), text('b')]);
  assert.deepEqual(read('<i>a\\*</i>b'), [em('a\\*'), text('b')]);
  // A word's own * before an italic run, the run closing before a character no reference can hold: read as
  // an escaped *, the italic's closer flanks as written, so it reads back marked with the character kept.
  assert.deepEqual(read('x*<i>y</i>\u0085'), [text('x*'), em('y'), text('\u0085')]);
});

test('a word written as a reference beside a run makes the run on its other side flank too', () => {
  // **x** then *.y* make **x***.y*: x is written &#120;, and the ** before it, after a, then needs a written so.
  assert.deepEqual(read('a<b>x</b><i>.y</i>'), [text('a'), strong('x'), em('.y')]);
  assert.deepEqual(read('<b>.</b><i>y</i>c'), [strong('.'), em('y'), text('c')]);
  // The run inside a piece: <ph>c<b>x</b></ph> is c**x**, its ** after c.
  assert.deepEqual(read('a<ph>c<b>x</b></ph><i>.y</i>'), [text('ac'), strong('x'), em('.y')]);
});

test('200,000 backslashes beside a run, flat or 32 marks deep, are read in linear time, every backslash kept', () => {
  const slashes = '\\'.repeat(200_000);
  const flat = underBudget(600, () => read(`${slashes}*<i>.b</i>${slashes}`));
  assert.deepEqual(flat, [text(`${slashes}*`), em('.b'), text(slashes)]);
  const deep = underBudget(600, () => read(`${'<i>x'.repeat(32)}${slashes}${'</i>'.repeat(32)}y`));
  assert.equal(JSON.stringify(deep).split('\\\\').length - 1, 200_000, 'every backslash kept');
});

test('a walk of references across a long piece builds that piece once: bold x then italic y, 50,000 times in a <ph>, then bold .', () => {
  // <ph><b>x</b><i>y</i>...</ph><b>.</b> is one piece **x***y*...**x***y* then **.**: the y before ***.** is written
  // as a reference, and so is every x and y back to the piece's start, one step per run. The piece is built once.
  const n = 50_000;
  const piece = '**x***y*'.repeat(n);
  const said = underBudget(400, () => flanked([piece, '**.**']));
  assert.equal(said, `${'**&#120;***&#121;*'.repeat(n)}**.**`);
  // The same walk read end to end, at a size the Markdown reader reads quickly: every bold and italic kept.
  const content = read(`<ph>${'<b>x</b><i>y</i>'.repeat(2000)}</ph><b>.</b>`);
  assert.equal(content.length, 4001);
  assert.equal(content.filter((k) => k.type === 'strong').length, 2001);
  assert.equal(content.filter((k) => k.type === 'em').length, 2000);
  assert.equal(JSON.stringify(content).includes('*'), false, 'no * read as words');
});
