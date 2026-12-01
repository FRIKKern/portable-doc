// A #example= link to an id no example has (a typo, or an example renamed since) opens the
// closest example and asks "did you mean"; with nothing close it opens the tour as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playgroundExamples } from './playground/examples.mjs';
import { closestExample } from './playground/near.js';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const empty = { getItem: () => null, setItem() {} };
const byId = (id) => examples.find((example) => example.id === id);

test('#example=block-calout opens the callout and asks did you mean', async () => {
  const callout = byId('block-callout');
  const opened = await opening(examples, '#example=block-calout', empty);
  assert.equal(opened.exampleId, 'block-callout');
  assert.equal(opened.text, JSON.stringify(callout.doc, null, 2));
  assert.equal(opened.status, 'There is no example called "block-calout"; did you mean Block types: callout?');
  assert.equal(opened.broken, undefined);
});

test('#example=code-unknwn_block_type finds code-unknown_block_type', async () => {
  assert.ok(byId('code-unknown_block_type'), 'the menu has the unknown_block_type mistake');
  const opened = await opening(examples, '#example=code-unknwn_block_type', empty);
  assert.equal(opened.exampleId, 'code-unknown_block_type');
  assert.match(opened.status, /did you mean Mistakes: unknown_block_type\?$/);
});

test('#example=zzzz opens the tour, broken, in the words it always had', async () => {
  const opened = await opening(examples, '#example=zzzz', empty);
  assert.equal(opened.exampleId, examples[0].id);
  assert.equal(opened.text, JSON.stringify(examples[0].doc, null, 2));
  assert.equal(opened.status, `There is no example called "zzzz". Showing ${examples[0].label} instead.`);
  assert.equal(opened.broken, true);
});

test('closestExample: within two edits, ties to the first in menu order, else the same name with another prefix', () => {
  const menu = [{ id: 'block-card' }, { id: 'block-cards' }, { id: 'block-callout' }, { id: 'old-note-text' }];
  assert.equal(closestExample(menu, 'block-carx')?.id, 'block-card');
  assert.equal(closestExample(menu, 'block-cardz')?.id, 'block-card', 'a tie goes to the first');
  assert.equal(closestExample(menu, 'block-callouts')?.id, 'block-callout');
  assert.equal(closestExample(menu, 'note-text')?.id, 'old-note-text', 'no prefix');
  assert.equal(closestExample(menu, 'spec-callout')?.id, 'block-callout', 'another prefix');
  assert.equal(closestExample(menu, 'block-xyzzy'), null);
  assert.equal(closestExample(menu, ''), null);
  assert.equal(closestExample(menu, 'x'.repeat(100_000)), null, 'a long id is far without measuring it');
});
