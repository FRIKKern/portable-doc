import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';

test("'A[^x] and B[^y].' with [^y] defined first reads 'A[2] and B[1].' and notes [Y, X]", () => {
  const blocks = fromMarkdown('A[^x] and B[^y].\n\n[^y]: Y.\n[^x]: X.');
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [{ type: 'text', value: 'A[2] and B[1].' }] },
    { type: 'footnote', notes: [{ text: 'Y.' }, { text: 'X.' }] },
  ]);
  assert.equal(validate({ blocks }).ok, true);
});

test('a marker with no definition stays as typed', () => {
  const blocks = fromMarkdown('A[^x] and C[^z].\n\n[^x]: X.');
  assert.deepEqual(blocks[0], { type: 'paragraph', content: [{ type: 'text', value: 'A[1] and C[^z].' }] });
});

test('a marker in inline code or a code block stays as typed', () => {
  const blocks = fromMarkdown('A[^x] and `[^x]`.\n\n```\nB[^x]\n```\n\n[^x]: X.');
  const para = blocks[0].content;
  assert.equal(para[0].value, 'A[1] and ');
  assert.deepEqual(para[1], { type: 'code', value: '[^x]' });
  assert.deepEqual(blocks[1], { type: 'code', value: 'B[^x]' });
});

test('markers in a heading, a list and a link are numbered too, and readMarkdown agrees', () => {
  const md = '# Title[^x]\n\n- Item[^x]\n\n[Link[^x]](https://example.com)\n\n[^x]: X.';
  const text = JSON.stringify(readMarkdown(md).blocks.slice(0, -1));
  assert.doesNotMatch(text, /\[\^x\]/);
  assert.equal(text.match(/\[1\]/g).length, 3);
  assert.deepEqual(readMarkdown(md).blocks, fromMarkdown(md));
});

test('with no definitions the text keeps its markers', () => {
  assert.deepEqual(fromMarkdown('Just text[^a].'), [{ type: 'paragraph', content: [{ type: 'text', value: 'Just text[^a].' }] }]);
});

test('an escaped marker stays as typed while an unescaped one is numbered', () => {
  assert.deepEqual(fromMarkdown('Fact\\[^a\\].\n\n[^a]: X.'), [
    { type: 'paragraph', content: [{ type: 'text', value: 'Fact[^a].' }] },
    { type: 'footnote', notes: [{ text: 'X.' }] },
  ]);
  const blocks = fromMarkdown('A[^a], B\\[^a] and `C\\[^a]`, D\\\\[^a].\n\n[^a]: X.');
  assert.deepEqual(blocks[0].content, [
    { type: 'text', value: 'A[1], B[^a] and ' },
    { type: 'code', value: 'C\\[^a]' },
    { type: 'text', value: ', D\\[1].' },
  ]);
});

test('a paragraph holding [^1] before a footnote block comes back from round-trip Markdown unchanged', () => {
  const blocks = [
    { type: 'paragraph', content: [{ type: 'text', value: 'Fact [^1].' }] },
    { type: 'footnote', notes: [{ text: 'X.' }] },
  ];
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.deepEqual(fromMarkdown(markdown), blocks);
});
