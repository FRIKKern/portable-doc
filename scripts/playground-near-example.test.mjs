// A #example= link naming no example (a typo, or an example renamed since the link was made)
// opens the closest example and says which, or the tour as before when none is close.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playgroundExamples } from './playground/examples.mjs';
import { closestExample } from './playground/near.js';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const empty = { getItem: () => null, setItem: () => {} };
const pretty = (id) => JSON.stringify(examples.find((example) => example.id === id).doc, null, 2);

test('a misspelled example id opens the closest example and says so', async () => {
  const opened = await opening(examples, '#example=block-calout', empty);
  assert.equal(opened.exampleId, 'block-callout');
  assert.equal(opened.text, pretty('block-callout'));
  assert.equal(opened.status, 'There is no example called "block-calout"; did you mean Block types: callout?');
  assert.equal(opened.broken, undefined);

  const code = await opening(examples, '#example=code-unknwn_block_type', empty);
  assert.equal(code.exampleId, 'code-unknown_block_type');
  assert.match(code.status, /; did you mean Mistakes: unknown_block_type\?$/);
});

test('an id far from every example opens the tour as before', async () => {
  const opened = await opening(examples, '#example=zzzz', empty);
  assert.equal(opened.exampleId, examples[0].id);
  assert.equal(opened.text, pretty(examples[0].id));
  assert.equal(opened.broken, true);
  assert.equal(opened.status, `There is no example called "zzzz". Showing ${examples[0].label} instead.`);
});

test('closestExample: edit distance at most 2, ties to menu order, else the same name under another prefix', () => {
  const menu = [{ id: 'block-note' }, { id: 'block-node' }, { id: 'code-too_deep' }];
  assert.equal(closestExample(menu, 'block-noe')?.id, 'block-note', 'a tie goes to the first in the menu');
  assert.equal(closestExample(menu, 'block-node')?.id, 'block-node');
  assert.equal(closestExample(menu, 'block-nxxe'), menu[0]);
  assert.equal(closestExample(menu, 'block-nxxx'), null, 'three edits is too far');
  assert.equal(closestExample(menu, 'mistake-too_deep')?.id, 'code-too_deep');
  assert.equal(closestExample(menu, 'toodeep'), null);
});
