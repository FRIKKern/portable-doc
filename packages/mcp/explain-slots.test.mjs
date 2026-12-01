// explain names a callout's or card's slot as the block shows it, so a person finds that part
// of the rendered block: slots/body/1 is "body, block 2", not field "slots" › field "body".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explain, where as bare } from './explain.js';

const para = { type: 'paragraph', content: [{ type: 'text', value: 'Tides' }] };
const doc = {
  blocks: [
    { type: 'card', id: 'offer', slots: { body: [para], action: [{ type: 'buton' }] } },
    para,
    { type: 'heading', level: 9 },
    { type: 'callout', slots: { body: [para, { tpye: 'paragraph' }], odd: { 0: para } } },
  ],
};
const where = (path, given = doc) => explain([{ code: 'unknown_block_type', path }], given)[0].where;

test('a block in a callout slot is "body, block 2"', () => {
  assert.equal(where('/blocks/3/slots/body/1/type'), 'block 4 (callout) › body, block 2 › field "type"');
  assert.equal(where('/blocks/3/slots/body/0/content/0'), 'block 4 (callout) › body, block 1 (paragraph) › field "content" › item 1 (text)');
});

test('a card action slot is "action, block 1", and the text carries the same words', () => {
  assert.equal(where('/blocks/0/slots/action/0'), 'block 1 (card, id "offer") › action, block 1 (buton)');
  const [error] = explain([{ code: 'unknown_block_type', path: '/blocks/0/slots/action/0/type' }], doc);
  assert.ok(error.text.startsWith('block 1 (card, id "offer") › action, block 1 (buton) › field "type": '), error.text);
});

test('a slot path reads by name without the doc too', () => {
  assert.equal(bare('/blocks/0/slots/body/2'), 'block 1 › body, block 3');
});

test('a path outside slots, or a slot that is not a list of blocks, reads as before', () => {
  assert.equal(where('/blocks/2/level'), 'block 3 (heading) › field "level"');
  assert.equal(where('/blocks/3/slots'), 'block 4 (callout) › field "slots"');
  assert.equal(where('/blocks/3/slots/body'), 'block 4 (callout) › field "slots" › field "body"');
  assert.equal(where('/blocks/3/slots/odd/0'), 'block 4 (callout) › field "slots" › field "odd" › field "0"');
});
