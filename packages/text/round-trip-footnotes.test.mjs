import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };
const para = { type: 'paragraph', content: [{ type: 'text', value: 'Sources one and two.' }] };
const footnote = { type: 'footnote', notes: [{ text: 'The source.' }, { text: 'Another source.' }] };

test('round-trip writes a footnote that ends the doc as [^n]: lines that read back as the block', () => {
  const blocks = [para, footnote];
  const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.match(markdown, /\n\[\^1\]: The source\.\n\[\^2\]: Another source\.\n?$/);
  assert.deepEqual(fromMarkdown(markdown), blocks);
});

test('a footnote before a paragraph, in a callout, or with a line break in a note is listed lost', () => {
  const before = toMarkdown([footnote, para], ROUND_TRIP);
  assert.deepEqual(before.lost.map((l) => [l.path, l.type]), [['/blocks/0', 'footnote']]);
  const callout = { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body: [footnote] } };
  const inside = toMarkdown([callout], ROUND_TRIP);
  assert.deepEqual(inside.lost.map((l) => [l.path, l.type]), [['/blocks/0/slots/body/0', 'footnote']]);
  const broken = { type: 'footnote', notes: [{ text: 'One line\nand another.' }] };
  const split = toMarkdown([para, broken], ROUND_TRIP);
  assert.deepEqual(split.lost.map((l) => [l.path, l.type]), [['/blocks/1', 'footnote']]);
  assert.doesNotMatch(split.markdown, /\[\^1\]:/);
});

test('readable Markdown still writes a footnote as a numbered list', () => {
  const markdown = toMarkdown([para, footnote]);
  assert.match(markdown, /^1\. The source\.$/m);
  assert.doesNotMatch(markdown, /\[\^\d\]:/);
});
