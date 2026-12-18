import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { numberMarkers, takeFootnotes } from './footnote-import.js';
import { fromMarkdown, readMarkdown } from './index.js';

test("'Text[^a].\\n\\n[^a]: The source.' gives a paragraph with Text[1]. and a footnote block that validates", () => {
  const blocks = fromMarkdown('Text[^a].\n\n[^a]: The source.');
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [{ type: 'text', value: 'Text[1].' }] },
    { type: 'footnote', notes: [{ text: 'The source.' }] },
  ]);
  assert.equal(validate({ blocks }).ok, true);
});

test('notes keep the order they are defined in, and readMarkdown gives the same blocks', () => {
  const md = 'One[^b] two[^a].\n\n[^b]: First.\n[^a]: Second.\n';
  const read = readMarkdown(md);
  assert.deepEqual(read.blocks.at(-1), { type: 'footnote', notes: [{ text: 'First.' }, { text: 'Second.' }] });
  assert.deepEqual(read.blocks, fromMarkdown(md));
  assert.equal(validate({ blocks: read.blocks }).ok, true);
});

test('a [^a]: line inside a ``` fence stays code', () => {
  const blocks = fromMarkdown('```\n[^a]: Not a note.\n```');
  assert.deepEqual(blocks, [{ type: 'code', value: '[^a]: Not a note.' }]);
});

test('definition lines become blank lines, so the line count holds', () => {
  const { markdown, notes } = takeFootnotes('A[^x].\n[^x]: Note.\nB.');
  assert.equal(markdown, 'A[^x].\n\nB.');
  assert.deepEqual(notes, [{ text: 'Note.' }]);
});

test('text with no definitions comes back as it was, with no footnote block', () => {
  assert.deepEqual(takeFootnotes('Just text[^a].'), { markdown: 'Just text[^a].', notes: [], numbers: new Map() });
  assert.equal(fromMarkdown('Just text.').some((b) => b.type === 'footnote'), false);
});

test('a definition is read as its line ends: spaces and tabs off its text, a closing \\r off, a line break inside makes none', () => {
  assert.deepEqual(takeFootnotes('A[^a].\n[^a]: x  y \t\r'), { markdown: 'A[^a].\n', notes: [{ text: 'x  y' }], numbers: new Map([['a', 1]]), kept: false });
  assert.deepEqual(takeFootnotes('[^a]: x\u2028y').notes, []);
  assert.deepEqual(takeFootnotes('[^a]: x\ry').notes, []);
  assert.deepEqual(takeFootnotes('[^a]:\u00a0x').notes, []);
  assert.deepEqual(takeFootnotes('[^a]: x\u00a0').notes, [{ text: 'x\u00a0' }]);
  assert.deepEqual(takeFootnotes('[^a b]: x').notes, []);
});

test('a marker is the leftmost [^name] whose run ends in ]: a [^ inside a run that ends in a space is none', () => {
  const numbers = new Map([['a', 1], ['[^a', 2]]);
  const text = (value) => numberMarkers({ type: 'text', value }, numbers).value;
  assert.equal(text('[^[^a] [^ [^a] [^b] [^a]'), '[2] [^ [1] [^b] [1]');
  assert.equal(text('[^[^ [^a]'), '[^[^ [1]');
  assert.equal(text('[^]] [^a'), '[^]] [^a');
});

test('a definition line with a long run of spaces inside its text is read in linear time', () => {
  const md = `A[^a].\n[^a]: x${' '.repeat(150_000)}y \t\r`;
  const { markdown, notes, numbers } = underBudget(250, () => takeFootnotes(md));
  assert.equal(markdown, 'A[^a].\n');
  assert.deepEqual(notes, [{ text: `x${' '.repeat(150_000)}y` }]);
  assert.deepEqual([...numbers], [['a', 1]]);
});

test('text of many [^ with no ] before a space is numbered in linear time', () => {
  const value = `${'[^'.repeat(150_000)} [^a].`;
  const out = underBudget(250, () => numberMarkers([{ type: 'text', value }], new Map([['a', 1]])));
  assert.deepEqual(out, [{ type: 'text', value: `${'[^'.repeat(150_000)} [1].` }]);
});
