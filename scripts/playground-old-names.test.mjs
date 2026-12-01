// The playground's Old names examples: one doc per field stored under its old name alone
// (fixtures/aliases/old-alone-*.json), each opened by a short #example= link and moved by
// Use current names.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { currentNamesIn } from './playground/editing.js';
import { oldNameFixtures, playgroundExamples } from './playground/examples.mjs';
import { opening } from './playground/ways-in.js';

const aliases = new URL('../fixtures/aliases/', import.meta.url);
const files = fs.readdirSync(aliases).filter((file) => file.startsWith('old-alone-') && file.endsWith('.json')).sort();
const examples = playgroundExamples();
const oldNames = examples.filter((example) => example.group === 'Old names');
const empty = { getItem: () => null, setItem() {} };

test('the menu holds one Old names example per old-alone fixture, its block as the fixture stores it', () => {
  assert.ok(files.length > 0, 'no old-alone fixtures');
  assert.equal(oldNames.length, files.length);
  for (const [i, file] of files.entries()) {
    const name = file.slice('old-alone-'.length, -'.json'.length);
    const example = oldNames[i];
    assert.equal(example.id, `old-${name}`);
    assert.equal(example.label, name);
    const fixture = JSON.parse(fs.readFileSync(new URL(file, aliases), 'utf8'));
    assert.deepEqual(example.doc, { blocks: [fixture.block] }, file);
  }
  assert.equal(new Set(examples.map((example) => example.id)).size, examples.length, 'example ids repeat');
  assert.deepEqual(examples.slice(-oldNames.length), oldNames, 'Old names come last');
});

test('oldNameFixtures keeps old-alone files only, by name', () => {
  assert.deepEqual(oldNameFixtures(['old-alone-note-text.json', 'current-name-wins.json', 'old-alone-criterion.json', 'old-alone-x.txt', 'README.md']), [
    ['criterion', 'old-alone-criterion.json'],
    ['note-text', 'old-alone-note-text.json'],
  ]);
});

test('Use current names moves a field in every Old names example', () => {
  for (const example of oldNames) {
    const named = currentNamesIn(JSON.stringify(example.doc, null, 2));
    assert.equal(named.error, undefined, example.id);
    assert.ok(named.moved >= 1, `${example.id}: nothing moved`);
    assert.equal(named.dropped, 0, example.id);
  }
});

test('#example=old-<name> opens that example', async () => {
  for (const example of oldNames) {
    const opened = await opening(examples, `#example=${example.id}`, empty);
    assert.equal(opened.exampleId, example.id);
    assert.equal(opened.broken, undefined, example.id);
    assert.deepEqual(JSON.parse(opened.text), example.doc, example.id);
  }
});
