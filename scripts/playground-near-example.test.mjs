// A #example= link to an id no example has (a typo, or an example renamed since) opens the
// closest example and says which, or the tour as before when none is close.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playgroundExamples } from './playground/examples.mjs';
import { closestExample } from './playground/near.js';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const empty = { getItem: () => null, setItem() {} };
const doc = (id) => JSON.stringify(examples.find((example) => example.id === id).doc, null, 2);

test('a misspelled block id opens the closest block and says so', async () => {
  const opened = await opening(examples, '#example=block-calout', empty);
  assert.equal(opened.exampleId, 'block-callout');
  assert.equal(opened.text, doc('block-callout'));
  assert.equal(opened.status, 'There is no example called "block-calout"; did you mean Block types: callout?');
  assert.equal(opened.broken, undefined);
});

test('a misspelled mistake id opens the closest mistake', async () => {
  const opened = await opening(examples, '#example=code-unknwn_block_type', empty);
  assert.equal(opened.exampleId, 'code-unknown_block_type');
  assert.equal(opened.status, 'There is no example called "code-unknwn_block_type"; did you mean Mistakes: unknown_block_type?');
});

test('an id far from every example opens the tour as before', async () => {
  const opened = await opening(examples, '#example=zzzz', empty);
  assert.equal(opened.exampleId, examples[0].id);
  assert.equal(opened.text, doc(examples[0].id));
  assert.equal(opened.broken, true);
  assert.equal(opened.status, `There is no example called "zzzz". Showing ${examples[0].label} instead.`);
});

test('closestExample: within two edits, else the same name under another prefix, ties to menu order', () => {
  const menu = [{ id: 'block-note' }, { id: 'block-code' }, { id: 'code-callout' }, { id: 'block-callout' }];
  assert.equal(closestExample(menu, 'block-nope').id, 'block-note');
  assert.equal(closestExample(menu, 'block-cxde').id, 'block-code');
  assert.equal(closestExample(menu, 'block-nxxe').id, 'block-note', 'a tie goes to the first');
  assert.equal(closestExample(menu, 'old-callout').id, 'code-callout', 'same name, another prefix');
  assert.equal(closestExample(menu, 'callout').id, 'code-callout', 'same name, no prefix');
  assert.equal(closestExample(menu, 'zzzz'), null);
  assert.equal(closestExample(menu, 'x'.repeat(5000)), null);
});
