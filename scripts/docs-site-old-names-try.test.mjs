import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TABLE } from '../packages/text/alias-table.js';
import { oldNamesBody, tryItFor } from './lib/docs-old-names.mjs';
import { oldNameFixtures, playgroundExamples } from './playground/examples.mjs';

const rowOf = (html, key) => new RegExp(`<tr data-alias="${key.replaceAll('.', '\\.').replaceAll('[', '\\[').replaceAll(']', '\\]')}">(.*?)</tr>`).exec(html)?.[1];

test('oldNamesBody links note.text to its playground example and leaves a key no fixture holds unlinked', () => {
  const html = oldNamesBody(TABLE.aliases, [], tryItFor(TABLE.aliases));
  assert.match(html, /<th>Playground<\/th><\/tr>/);
  const note = rowOf(html, 'note.text');
  assert.ok(note, 'no note.text row');
  assert.match(note, /<a class="try-it" href="playground\.html#example=old-note-text">Try it<\/a>/);
  const poster = rowOf(html, 'asciicast.poster');
  assert.ok(poster, 'no asciicast.poster row');
  assert.ok(!poster.includes('<a '), 'asciicast.poster has no old-alone fixture, so no link');
});

test('every Try it link names an example the playground has', () => {
  const ids = new Set(playgroundExamples().map((example) => example.id));
  const links = [...tryItFor(TABLE.aliases).values()];
  assert.ok(links.length > 0 && oldNameFixtures().length > 0, 'no old name links, so nothing to check');
  for (const id of links) assert.ok(ids.has(id), `${id} is not a playground example`);
});

test('a fixture maps to the key whose path holds the old name, of that key\'s block type', () => {
  const tryIt = tryItFor(TABLE.aliases);
  assert.equal(tryIt.get('list.items[].text'), 'old-list-item-text');
  assert.equal(tryIt.get('task-detail.criteria[].criterion'), 'old-criterion');
  assert.equal(tryIt.get('task-detail.task.criteria[].criterion'), 'old-task-criterion');
  assert.equal(tryIt.get('inline:text.text'), 'old-leaf-text');
  assert.equal(tryIt.has('paragraph.text'), false);
});

test('a fixture of another block type does not link', () => {
  const tryIt = tryItFor({ 'list.items[].text': {} }, [['bullet', { type: 'bulletList', items: [{ text: 'x' }] }]]);
  assert.equal(tryIt.size, 0);
});
