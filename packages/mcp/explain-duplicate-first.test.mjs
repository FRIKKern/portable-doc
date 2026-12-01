// explain names the block that already holds a duplicate id, so an agent renames the right one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const call = async (name, args) => (await callTool({}, name, args)).structuredContent;
const dupes = (explanations) => explanations.filter((e) => e.code === 'duplicate_block_id');

test('an id at /blocks/0 and again at /blocks/2/blocks/1 names /blocks/0 as the first', async () => {
  const doc = {
    blocks: [
      { id: 'a', type: 'paragraph', text: 'One' },
      { type: 'paragraph', text: 'Two' },
      { type: 'section', blocks: [{ type: 'paragraph', text: 'Inside' }, { id: 'a', type: 'paragraph', text: 'Three' }] },
    ],
  };
  const [told] = dupes((await call('validate', { doc, explain: true })).explanations);
  assert.equal(told.path, '/blocks/2/blocks/1/id');
  assert.equal(told.first, '/blocks/0');
  assert.ok(told.text.endsWith('The first block with this id is at block 1 (paragraph, id "a").'), told.text);
});

test('three blocks with id a give the first block for both later errors', async () => {
  const doc = { blocks: ['One', 'Two', 'Three'].map((text) => ({ id: 'a', type: 'paragraph', text })) };
  const told = dupes((await call('validate', { doc, explain: true })).explanations);
  assert.deepEqual(told.map((e) => [e.path, e.first]), [['/blocks/1/id', '/blocks/0'], ['/blocks/2/id', '/blocks/0']]);
});

test('a bare blocks array names the first block by its own pointer', async () => {
  const doc = [{ id: 'a', type: 'paragraph', text: 'One' }, { id: 'a', type: 'paragraph', text: 'Two' }];
  const [told] = dupes((await call('validate', { doc, explain: true })).explanations);
  assert.equal(told.first, '/0');
});

test('explain without a doc gives first null and leaves the text as it was', async () => {
  const [told] = (await call('explain', { errors: [{ code: 'duplicate_block_id', path: '/blocks/1/id', message: 'id "a" is already used at /blocks/0/id' }] })).explanations;
  assert.equal(told.first, null);
  assert.match(told.text, /Refused when [^]*\.$/);
  assert.doesNotMatch(told.text, /The first block/);
});

test('other codes carry no first', async () => {
  const doc = { blocks: [{ type: 'heading', level: 9, text: 'x' }] };
  const [told] = (await call('validate', { doc, explain: true })).explanations;
  assert.equal(told.code, 'value_not_allowed');
  assert.equal(Object.hasOwn(told, 'first'), false);
});
