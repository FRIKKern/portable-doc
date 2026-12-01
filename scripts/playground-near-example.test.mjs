// A #example=<id> link naming no example (a typo, or an example renamed since) opens the example
// it most likely meant and asks 'did you mean' it; with none near, it opens the tour as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playgroundExamples } from './playground/examples.mjs';
import { closestExample, distance } from './playground/near.js';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const empty = { getItem: () => null, setItem() {} };
const pretty = (id) => JSON.stringify(examples.find((example) => example.id === id).doc, null, 2);

test('edit distance counts inserts, deletes and swaps', () => {
  assert.equal(distance('block-calout', 'block-callout'), 1);
  assert.equal(distance('kitten', 'sitting'), 3);
  assert.equal(distance('', 'abc'), 3);
  assert.equal(distance('same', 'same'), 0);
});

test('#example=block-calout opens Block types: callout and says it guessed', async () => {
  const opened = await opening(examples, '#example=block-calout', empty);
  assert.equal(opened.exampleId, 'block-callout');
  assert.equal(opened.text, pretty('block-callout'));
  assert.equal(opened.status, 'There is no example called "block-calout"; did you mean Block types: callout?');
  assert.equal(opened.broken, undefined);
});

test('#example=code-unknwn_block_type finds code-unknown_block_type', async () => {
  const opened = await opening(examples, '#example=code-unknwn_block_type', empty);
  assert.equal(opened.exampleId, 'code-unknown_block_type');
  assert.equal(opened.status, 'There is no example called "code-unknwn_block_type"; did you mean Mistakes: unknown_block_type?');
});

test('the same name with another prefix, or none, is found', async () => {
  assert.equal((await opening(examples, '#example=callout', empty)).exampleId, 'block-callout');
  assert.equal((await opening(examples, '#example=code-callout', empty)).exampleId, 'block-callout');
});

test('ties go to the first in menu order', () => {
  const menu = [{ id: 'a-one' }, { id: 'a-two' }, { id: 'b-one' }];
  assert.equal(closestExample(menu, 'a-ond').id, 'a-one');
  assert.equal(closestExample(menu, 'x-onx').id, 'a-one', 'a-one and b-one are both 2 away');
  assert.equal(closestExample(menu, 'zzzzzz'), undefined);
});

test('#example=zzzz opens the tour, broken, in the words of before', async () => {
  const opened = await opening(examples, '#example=zzzz', empty);
  assert.equal(opened.exampleId, examples[0].id);
  assert.equal(opened.text, pretty(examples[0].id));
  assert.equal(opened.status, `There is no example called "zzzz". Showing ${examples[0].label} instead.`);
  assert.equal(opened.broken, true);
});
