import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { takeFootnotes } from './footnote-import.js';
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
