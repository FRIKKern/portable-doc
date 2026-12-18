import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readMarkdown } from './from-markdown.js';

// A fence's source lost its trailing newlines by replace(/\n+$/, ''), and a block's ' ^name' was found in its
// last text by /[ \t]+\^([A-Za-z0-9-]+)$/: both tried every start in a long run (of newlines, of spaces), so a
// fence of many blank lines before its last word, or a paragraph of a long space run before its ^name's word,
// read as a square, seconds at this size. Each now reads in one pass and gives what the regex gave.
const N = 60_000;
const NL = '\n'.repeat(N);
const RUN = ' '.repeat(N);

test('a fence with a long run of blank lines inside reads in linear time', () => {
  const read = underBudget(250, () => readMarkdown('```js\na' + NL + 'b\n```\n'));
  assert.deepEqual(read, { blocks: [{ type: 'code', value: `a${NL}b`, lang: 'js' }], notices: [], work: 120018 });
});

test('a fence in a list item with a long run of blank lines inside reads in linear time', () => {
  const read = underBudget(250, () => readMarkdown('- x\n\n  ```js\n  a' + NL + '  b\n  ```\n'));
  assert.deepEqual(read, {
    blocks: [{ type: 'list', ordered: false, items: [[{ type: 'text', value: 'x ' }, { type: 'code', value: `a${NL}b` }]] }],
    notices: [],
    work: 240066,
  });
});

test("a paragraph with a long run of spaces before its ' ^name' word reads in linear time", () => {
  const read = underBudget(250, () => readMarkdown(`a${RUN}b ^x\n`));
  assert.deepEqual(read, { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: `a${RUN}b` }], id: 'x' }], notices: [], work: 60009 });
});

test('trailing newlines and the spaces and tabs before ^name come off as the regexes took them', () => {
  const blocks = (md) => readMarkdown(md).blocks;
  assert.deepEqual(blocks('```js\na\n\n\n```\n'), [{ type: 'code', value: 'a', lang: 'js' }]);
  assert.deepEqual(blocks('```js\na\n \n\n```\n'), [{ type: 'code', value: 'a\n ', lang: 'js' }]);
  assert.deepEqual(blocks('```\n\n\n\n```\n'), [{ type: 'code', value: '' }]);
  assert.deepEqual(blocks('- x\n\n  ```js\n  a\n\n\n  b\n  ```\n'), [
    { type: 'list', ordered: false, items: [[{ type: 'text', value: 'x ' }, { type: 'code', value: 'a\n\n\nb' }]] },
  ]);
  assert.deepEqual(blocks('a \t \t^x\n'), [{ type: 'paragraph', content: [{ type: 'text', value: 'a' }], id: 'x' }]);
  assert.deepEqual(blocks('a  b ^x\n'), [{ type: 'paragraph', content: [{ type: 'text', value: 'a  b' }], id: 'x' }]);
  assert.deepEqual(blocks('a ^x-1\n'), [{ type: 'paragraph', content: [{ type: 'text', value: 'a' }], id: 'x-1' }]);
  assert.deepEqual(blocks('a^x\n'), [{ type: 'paragraph', content: [{ type: 'text', value: 'a^x' }] }]);
  assert.deepEqual(blocks('a ^x y\n'), [{ type: 'paragraph', content: [{ type: 'text', value: 'a ^x y' }] }]);
});
