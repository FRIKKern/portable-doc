// A #example= link to an example that is not there (a typo, or renamed since the link was made)
// opens the closest example and asks if that was meant; with none close it opens the tour as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playgroundExamples } from './playground/examples.mjs';
import { closestExample, editDistance } from './playground/near.js';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const empty = { getItem: () => null, setItem() {} };
const byId = (id) => examples.find((example) => example.id === id);

test('a misspelled id opens the closest example and says which', async () => {
  const opened = await opening(examples, '#example=block-calout', empty);
  assert.equal(opened.exampleId, 'block-callout');
  assert.equal(opened.text, JSON.stringify(byId('block-callout').doc, null, 2));
  assert.equal(opened.status, 'There is no example called "block-calout"; did you mean Block types: callout?');
  assert.equal(opened.broken, true, 'the link is still dropped, so a reload opens the page');
});

test('a mistake example is found two edits away', async () => {
  assert.ok(byId('code-unknown_block_type'), 'the menu has the unknown_block_type mistake');
  const opened = await opening(examples, '#example=code-unknwn_block_type', empty);
  assert.equal(opened.exampleId, 'code-unknown_block_type');
  assert.equal(opened.status, 'There is no example called "code-unknwn_block_type"; did you mean Mistakes: unknown_block_type?');
});

test('nothing close opens the tour with today\'s words', async () => {
  const opened = await opening(examples, '#example=zzzz', empty);
  assert.equal(opened.exampleId, examples[0].id);
  assert.equal(opened.text, JSON.stringify(examples[0].doc, null, 2));
  assert.equal(opened.status, `There is no example called "zzzz". Showing ${examples[0].label} instead.`);
  assert.equal(opened.broken, true);
});

test('closestExample: fewest edits, ties to menu order, then the same name under another prefix', () => {
  const menu = [{ id: 'block-note' }, { id: 'block-nose' }, { id: 'block-callout' }];
  assert.equal(editDistance('block-calout', 'block-callout'), 1);
  assert.equal(closestExample(menu, 'block-nooe').id, 'block-note', 'a tie goes to the first');
  assert.equal(closestExample(menu, 'block-nose').id, 'block-nose', 'the fewest edits win');
  assert.equal(closestExample(menu, 'callout').id, 'block-callout');
  assert.equal(closestExample(menu, 'code-callout').id, 'block-callout');
  assert.equal(closestExample(menu, 'block-nothing'), undefined);
  assert.equal(closestExample(menu, ''), undefined);
  assert.equal(closestExample(menu, 'x'.repeat(100_000)), undefined, 'a huge id is not compared');
});
