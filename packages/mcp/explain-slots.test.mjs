// explain names a card's or callout's slot as the block does, so a person finds that part of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explain, where as whereNoDoc } from './explain.js';

const para = { type: 'paragraph', content: [{ type: 'text', value: 'Hi' }] };
const doc = {
  blocks: [
    { type: 'card', slots: { action: [{ type: 'button' }], body: [para] } },
    para,
    para,
    { type: 'callout', slots: { body: [para, { type: 'bannr' }] } },
  ],
};
const where = (path, given = doc) => explain([{ code: 'unknown_block_type', path }], given)[0].where;

test('a block in a callout body is named by its slot: body, block 2', () => {
  assert.equal(where('/blocks/3/slots/body/1/type'), 'block 4 (callout) › body, block 2 (bannr) › field "type"');
  assert.equal(whereNoDoc('/blocks/3/slots/body/1/type'), 'block 4 › body, block 2 › field "type"');
});

test('a card action slot is action, block 1', () => {
  assert.equal(where('/blocks/0/slots/action/0'), 'block 1 (card) › action, block 1 (button)');
  assert.equal(where('/blocks/0/slots/body/0/content/0'), 'block 1 (card) › body, block 1 (paragraph) › field "content" › item 1 (text)');
});

test('the slot itself, or slots with no name after it, name what is there', () => {
  assert.equal(where('/blocks/3/slots/body'), 'block 4 (callout) › body');
  assert.equal(where('/blocks/3/slots'), 'block 4 (callout) › field "slots"');
});

test('a field path outside slots reads as before', () => {
  assert.equal(where('/blocks/1/content/0/value'), 'block 2 (paragraph) › field "content" › item 1 (text) › field "value"');
  assert.equal(where('/blocks/0/title'), 'block 1 (card) › field "title"');
});
