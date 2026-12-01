// explain names the block that already holds a duplicate id, so an agent renames the right one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const call = async (name, args) => (await callTool({}, name, args)).structuredContent;
const dupes = (explanations) => explanations.filter((e) => e.code === 'duplicate_block_id');

test('a nested duplicate names the top block that holds the id first', async () => {
  const doc = {
    blocks: [
      { id: 'a', type: 'paragraph', text: 'First.' },
      { type: 'paragraph', text: 'Between.' },
      { type: 'section', blocks: [{ type: 'paragraph', text: 'Inside.' }, { id: 'a', type: 'paragraph', text: 'Again.' }] },
    ],
  };
  const checked = await call('validate', { doc, explain: true });
  const [told] = dupes(checked.explanations);
  assert.equal(told.path, '/blocks/2/blocks/1/id');
  assert.equal(told.first, '/blocks/0');
  assert.match(told.text, /The first block with this id is at block 1 \(paragraph, id "a"\)\.$/);
});

test('three blocks with one id give the first block for both later errors', async () => {
  const doc = { blocks: ['One.', 'Two.', 'Three.'].map((text) => ({ id: 'a', type: 'paragraph', text })) };
  const told = dupes((await call('validate', { doc, explain: true })).explanations);
  assert.deepEqual(told.map((t) => t.path), ['/blocks/1/id', '/blocks/2/id']);
  assert.deepEqual(told.map((t) => t.first), ['/blocks/0', '/blocks/0']);
});

test('a bare blocks array names the first block without /blocks in front', async () => {
  const doc = [{ id: 'a', type: 'paragraph', text: 'One.' }, { id: 'a', type: 'paragraph', text: 'Two.' }];
  const [told] = dupes((await call('validate', { doc, explain: true })).explanations);
  assert.equal(told.first, '/0');
});

test('explain without a doc gives first null and the text unchanged; other codes get no first', async () => {
  const errors = [{ code: 'duplicate_block_id', path: '/blocks/1/id', message: 'id "a" is already used at /blocks/0/id' }, { code: 'unknown_block_type', path: '/blocks/0/type' }];
  const [dup, other] = (await call('explain', { errors })).explanations;
  assert.equal(dup.first, null);
  assert.doesNotMatch(dup.text, /The first block/);
  assert.equal(Object.hasOwn(other, 'first'), false);
});
