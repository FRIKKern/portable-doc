import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMarkdown } from './index.js';

const keysOf = (markdown) => readMarkdown(markdown).front?.keys;

test('a > block folds its lines with spaces and keeps one trailing break', () => {
  const read = readMarkdown('---\ntitle: Guide\ndescription: >\n  One\n  two\n---\nText');
  assert.deepEqual(read.front?.keys, { title: 'Guide', description: 'One two\n' });
  assert.deepEqual(read.blocks.map((b) => b.type), ['paragraph']);
});

test('| keeps the line breaks; - drops the trailing one, + keeps the blank lines', () => {
  assert.deepEqual(keysOf('---\nsummary: |\n  One\n  two\n---\n'), { summary: 'One\ntwo\n' });
  assert.deepEqual(keysOf('---\nsummary: >-\n  One\n  two\nauthor: Ada\n---\n'), { summary: 'One two', author: 'Ada' });
  assert.deepEqual(keysOf('---\nsummary: |-\n  One\n\n  two\n---\n'), { summary: 'One\n\ntwo' });
  assert.deepEqual(keysOf('---\nsummary: >+\n  One\n\n  two\n\n---\n'), { summary: 'One\ntwo\n\n' });
  assert.deepEqual(keysOf('---\nsummary: >\n  One\n    code\n  two\n---\n'), { summary: 'One\n  code\ntwo\n' });
});

test('a block as the title, or one with an indentation sign, leaves keys unset', () => {
  for (const front of ['title: >\n  A\n  B', 'summary: |2\n  One', 'summary: >\n  One\n two']) {
    assert.equal(keysOf(`---\n${front}\n---\nText\n`), null, front);
  }
});
