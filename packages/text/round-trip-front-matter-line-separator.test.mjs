import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMarkdown, toMarkdown } from './index.js';

// front-matter.js reads U+2028 and U+2029 as line breaks, so a --- key line holding one is not a
// key line and none of the front matter reads back. Round-trip mode must list such a value as lost
// and keep the rest, never write it and drop every key with nothing listed.
const ROUND_TRIP = { mode: 'round-trip' };
const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'Body' }] }];

for (const [name, sep] of [['U+2028', ' '], ['U+2029', ' ']]) {
  test(`a meta string holding ${name} is lost, the rest of the front matter kept`, () => {
    const doc = { title: 'Hi', meta: { tags: ['a'], note: `one${sep}two` }, blocks };
    const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
    assert.deepEqual(lost, [{ path: '/meta/note', id: null, type: null, reason: 'front_matter' }]);
    const back = readMarkdown(markdown);
    assert.deepEqual(back.front.keys, { title: 'Hi', tags: ['a'] });
    assert.deepEqual(back.blocks, blocks);
  });

  test(`a meta list item holding ${name} is lost, the rest of the front matter kept`, () => {
    const doc = { title: 'Hi', meta: { tags: ['a', `b${sep}c`], draft: true }, blocks };
    const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
    assert.deepEqual(lost, [{ path: '/meta/tags', id: null, type: null, reason: 'front_matter' }]);
    const back = readMarkdown(markdown);
    assert.deepEqual(back.front.keys, { title: 'Hi', draft: true });
    assert.deepEqual(back.blocks, blocks);
  });

  test(`a title holding ${name} is lost, the meta kept`, () => {
    const doc = { title: `Hi${sep}there`, meta: { author: 'Docs team' }, blocks };
    const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
    assert.deepEqual(lost, [{ path: '/title', id: null, type: null, reason: 'front_matter' }]);
    const back = readMarkdown(markdown);
    assert.deepEqual(back.front.keys, { author: 'Docs team' });
    assert.deepEqual(back.blocks, blocks);
  });
}

test('every value without a separator still reads back whole', () => {
  const doc = { title: 'Hi', meta: { tags: ['a', 'b, c'], note: 'one two', draft: false, weight: 3 }, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.deepEqual(readMarkdown(markdown).front.keys, { title: 'Hi', ...doc.meta });
});
