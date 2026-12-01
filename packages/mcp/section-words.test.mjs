import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stats } from '../cli/doc-stats.js';
import { callTool } from './tools.js';

const doc = {
  blocks: [
    { id: 'intro', type: 'heading', level: 2, text: 'Intro' },
    { id: 'p1', type: 'paragraph', text: 'one two three' },
    { id: 'p2', type: 'paragraph', text: 'four five six seven' },
    { id: 'empty', type: 'heading', level: 2, text: 'Empty heading here' },
    { id: 'last', type: 'heading', level: 2, text: 'Last' },
  ],
};
const read = async (id) => (await callTool({}, 'section', { doc, id })).structuredContent;

test('a section reply counts its words, the heading included, and a reading time rounded up', async () => {
  const got = await read('intro');
  assert.equal(got.words, 8);
  assert.equal(got.minutes, 1);
  assert.deepEqual([got.from, got.to, got.next, got.parent], [0, 3, 'empty', '/blocks']);
});

test('a heading-only section counts its title', async () => {
  const got = await read('empty');
  assert.deepEqual(got.blocks.map((b) => b.id), ['empty']);
  assert.equal(got.words, 3);
  assert.equal(got.minutes, 1);
});

test('the counts equal stats of the same blocks', async () => {
  for (const id of ['intro', 'empty', 'last']) {
    const got = await read(id);
    const s = stats(got.blocks);
    assert.deepEqual([got.words, got.minutes], [s.words, s.minutes], id);
  }
});

test('a long section reads in more than one minute', async () => {
  const long = { blocks: [{ id: 'h', type: 'heading', level: 1, text: 'Long' }, { type: 'paragraph', text: Array(230).fill('word').join(' ') }] };
  const got = (await callTool({}, 'section', { doc: long, id: 'h' })).structuredContent;
  assert.deepEqual([got.words, got.minutes], [231, 2]);
});
