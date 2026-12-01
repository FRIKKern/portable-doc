// A #example= link to an id no example has opens the closest example and says which, so a
// typo or a renamed example still lands the reader near what the link meant.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closestExample } from './playground/near.js';
import { playgroundExamples } from './playground/examples.mjs';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const empty = { getItem: () => null, setItem() {} };
const docOf = (id) => JSON.stringify(examples.find((example) => example.id === id).doc, null, 2);

test('a misspelled id opens the closest example with a did-you-mean', async () => {
  const opened = await opening(examples, '#example=block-calout', empty);
  assert.equal(opened.exampleId, 'block-callout');
  assert.equal(opened.text, docOf('block-callout'));
  assert.equal(opened.status, 'There is no example called "block-calout"; did you mean Block types: callout?');
  assert.equal(opened.broken, true, 'the link is dropped, so a reload opens the page');

  const code = await opening(examples, '#example=code-unknwn_block_type', empty);
  assert.equal(code.exampleId, 'code-unknown_block_type');
  assert.equal(code.status, 'There is no example called "code-unknwn_block_type"; did you mean Mistakes: unknown_block_type?');
});

test('an id with nothing close opens the tour as before', async () => {
  const opened = await opening(examples, '#example=zzzz', empty);
  assert.equal(opened.exampleId, examples[0].id);
  assert.equal(opened.text, docOf(examples[0].id));
  assert.equal(opened.broken, true);
  assert.equal(opened.status, `There is no example called "zzzz". Showing ${examples[0].label} instead.`);
});

test('closestExample: fewest edits, ties to menu order, else the same name under another prefix', () => {
  const menu = [{ id: 'block-note' }, { id: 'block-nose' }, { id: 'code-heading' }, { id: 'block-heading' }];
  assert.equal(closestExample(menu, 'block-noxe').id, 'block-note', 'a tie goes to the first in the menu');
  assert.equal(closestExample(menu, 'block-nos').id, 'block-nose');
  assert.equal(closestExample(menu, 'old-heading').id, 'code-heading', 'same name, another prefix');
  assert.equal(closestExample(menu, 'block-headin').id, 'block-heading', 'one edit beats a prefix match');
  assert.equal(closestExample(menu, 'note'), null, 'no prefix, too many edits');
  assert.equal(closestExample(menu, 'x'.repeat(100_000)), null);
});
