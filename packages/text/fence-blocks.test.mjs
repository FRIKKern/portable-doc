import assert from 'node:assert/strict';
import { test } from 'node:test';
import { everyBlockAllowed, slotPaths } from './fence-blocks.js';

test('a caller cannot change the schema paths the fence checks use', () => {
  const { blocks, inline } = slotPaths('callout');
  assert.throws(() => blocks.pop(), TypeError);
  assert.throws(() => { blocks[0][0] = 'other'; }, TypeError);
  assert.throws(() => inline.pop(), TypeError);
  assert.throws(() => { inline[0][0] = 'other'; }, TypeError);
  const fence = [{ type: 'callout', slots: { body: [{ type: 'divider' }] } }];
  assert.equal(everyBlockAllowed(fence, new Set(['callout'])), false);
});
