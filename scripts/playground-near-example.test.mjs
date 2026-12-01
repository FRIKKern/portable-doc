// A playground link to an example id that names none (a typo, or an id renamed since the link
// was made) opens the closest example and says which; with none close it opens the tour as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closestExample } from './playground/near.js';
import { playgroundExamples } from './playground/examples.mjs';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const doc = (id) => JSON.stringify(examples.find((example) => example.id === id).doc, null, 2);

test('a misspelled #example= link opens the closest example and asks if it was meant', async () => {
  const opened = await opening(examples, '#example=block-calout');
  assert.equal(opened.exampleId, 'block-callout');
  assert.equal(opened.text, doc('block-callout'));
  assert.equal(opened.status, 'There is no example called "block-calout"; did you mean Block types: callout?');
  assert.equal(opened.broken, undefined);

  const code = await opening(examples, '#example=code-unknwn_block_type');
  assert.equal(code.exampleId, 'code-unknown_block_type');
  assert.equal(code.status, 'There is no example called "code-unknwn_block_type"; did you mean Mistakes: unknown_block_type?');
});

test('the same name under another prefix, or none, opens that example', async () => {
  assert.equal((await opening(examples, '#example=callout')).exampleId, 'block-callout');
  assert.equal((await opening(examples, '#example=code-callout')).exampleId, 'block-callout');
});

test('with nothing close the link opens the tour and says so, as before', async () => {
  const unknown = await opening(examples, '#example=zzzz');
  assert.equal(unknown.exampleId, examples[0].id);
  assert.equal(unknown.text, doc(examples[0].id));
  assert.equal(unknown.broken, true);
  assert.equal(unknown.status, `There is no example called "zzzz". Showing ${examples[0].label} instead.`);
});

test('closestExample takes the fewest edits, at most two, ties to the first in menu order', () => {
  const menu = [{ id: 'block-aa' }, { id: 'block-ab' }, { id: 'block-abc' }, { id: 'old-xyz' }];
  assert.equal(closestExample(menu, 'block-ac').id, 'block-aa', 'a tie goes to the first');
  assert.equal(closestExample(menu, 'block-abcd').id, 'block-abc', 'one edit beats two');
  assert.equal(closestExample(menu, 'block-xyz').id, 'old-xyz', 'another prefix');
  assert.equal(closestExample(menu, 'block-qqqqq'), null, 'three edits is too far');
  assert.equal(closestExample([], 'block-aa'), null);
});
