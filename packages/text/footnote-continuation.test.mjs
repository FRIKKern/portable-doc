import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { takeFootnotes } from './footnote-import.js';
import { fromMarkdown, readMarkdown } from './index.js';

// GitHub reads a line indented four columns or more right under a [^name]: definition as more of that
// note. Import cut the note at its first line and read the rest as an indented code block in the body.

test('an indented line under a definition goes on its note, not into a code block', () => {
  const blocks = fromMarkdown('Hi[^1].\n\n[^1]: The first line\n    and the second.\n');
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [{ type: 'text', value: 'Hi[1].' }] },
    { type: 'footnote', notes: [{ text: 'The first line and the second.' }] },
  ]);
  assert.equal(validate({ blocks }).ok, true);
});

test('several indented lines, a tab, CRLF and trailing blanks all join one note', () => {
  const blocks = fromMarkdown('A[^a] b[^b].\r\n\r\n[^a]: One\r\n    two  \r\n\tthree\r\n[^b]: Four\r\n');
  assert.deepEqual(blocks.at(-1), { type: 'footnote', notes: [{ text: 'One two three' }, { text: 'Four' }] });
  assert.deepEqual(readMarkdown('A[^a].\n\n[^a]: One\n    two\n').blocks, fromMarkdown('A[^a].\n\n[^a]: One\n    two\n'));
});

test('line numbers hold: the continuation line is blanked, not removed', () => {
  const md = 'Hi[^1].\n\n[^1]: One\n    two\nAfter.\n';
  const { markdown, notes } = takeFootnotes(md);
  assert.deepEqual(notes, [{ text: 'One two' }]);
  assert.equal(markdown.split('\n').length, md.split('\n').length);
  assert.deepEqual(fromMarkdown(md).slice(0, 2), [
    { type: 'paragraph', content: [{ type: 'text', value: 'Hi[1].' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'After.' }] },
  ]);
});

test('a less indented line, a blank line before it, or a line opening a block is left as it was', () => {
  assert.deepEqual(fromMarkdown('x[^1]\n\n[^1]: note\n\n    code after a blank\n'), [
    { type: 'paragraph', content: [{ type: 'text', value: 'x[1]' }] },
    { type: 'code', value: 'code after a blank' },
    { type: 'footnote', notes: [{ text: 'note' }] },
  ]);
  assert.deepEqual(takeFootnotes('x[^1]\n\n[^1]: note\n  two spaces\n').notes, [{ text: 'note' }]);
  for (const opens of ['- item', '1. item', '> quote', '# heading', '```js', '~~~', '<div>'])
    assert.deepEqual(takeFootnotes(`x[^1]\n\n[^1]: note\n    ${opens}\n`).notes, [{ text: 'note' }], opens);
});

test('many continuation lines read in linear time', () => {
  const n = 40_000;
  const md = `x[^1]\n\n[^1]: start\n${'    more words\n'.repeat(n)}`;
  const { notes } = underBudget(1000, () => takeFootnotes(md));
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text.length, 'start'.length + n * ' more words'.length);
});

test('a CRLF fence holding a definition and an indented line stays code, with no note', () => {
  for (const fence of ['```', '~~~']) {
    const blocks = fromMarkdown(`Hi.\r\n\r\n${fence}\r\n[^1]: one\r\n    two\r\n${fence}\r\n`);
    assert.deepEqual(blocks, [
      { type: 'paragraph', content: [{ type: 'text', value: 'Hi.' }] },
      { type: 'code', value: '[^1]: one\n    two' },
    ], fence);
  }
});

test('[^1]: with nothing after it takes its words from the indented lines below', () => {
  for (const md of ['Hi[^1].\n\n[^1]:\n    body\n', 'Hi[^1].\r\n\r\n[^1]:  \r\n    body\r\n    more\r\n']) {
    const blocks = fromMarkdown(md);
    assert.deepEqual(blocks, [
      { type: 'paragraph', content: [{ type: 'text', value: 'Hi[1].' }] },
      { type: 'footnote', notes: [{ text: md.includes('more') ? 'body more' : 'body' }] },
    ]);
    assert.equal(validate({ blocks }).ok, true);
  }
  // With no indented line under it there is no note, as before.
  assert.deepEqual(takeFootnotes('Hi[^1].\n\n[^1]:\nAfter.\n').notes, []);
});
