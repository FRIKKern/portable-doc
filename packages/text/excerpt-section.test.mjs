import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toExcerpt } from './index.js';

const para = (text) => ({ type: 'paragraph', text });
const doc = [
  { type: 'h1', id: 'guide', text: 'Guide' },
  para('An intro paragraph about the tool.'),
  { type: 'h2', id: 'install', text: 'Install' },
  para('Run the installer now and wait.'),
  { type: 'h2', text: 'Get started' },
  para('Open the app.'),
];

test('section excerpts the words under that heading, not the heading or the doc before it', () => {
  assert.equal(toExcerpt(doc, { words: 3, section: 'install' }), 'Run the installer…');
  assert.equal(toExcerpt(doc, { words: 30, section: 'install' }), 'Run the installer now and wait.');
  assert.equal(toExcerpt(doc, { words: 3 }), 'Guide An intro…');
});

test('a heading without an id is found by its anchor', () => {
  assert.equal(toExcerpt(doc, { words: 30, section: 'get-started' }), 'Open the app.');
});

test('an unknown section gives an empty string', () => {
  assert.equal(toExcerpt(doc, { words: 30, section: 'nope' }), '');
  assert.equal(toExcerpt(doc, { chars: 40, section: 'nope' }), '');
});

test('a section that is not a string is a TypeError', () => {
  assert.throws(() => toExcerpt(doc, { words: 3, section: 5 }), TypeError);
  assert.throws(() => toExcerpt(doc, { words: 3, section: null }), TypeError);
});
