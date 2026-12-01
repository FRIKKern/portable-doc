import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const doc = [
  { type: 'h1', id: 'guide', text: 'Guide' },
  { type: 'paragraph', text: 'Intro.' },
  { type: 'h2', id: 'install', text: 'Install' },
  { type: 'paragraph', text: 'Get it.' },
  { type: 'h3', id: 'mac', text: 'Mac' },
  { type: 'paragraph', text: 'Use brew.' },
  { type: 'h2', id: 'use', text: 'Use' },
  { type: 'paragraph', text: 'Run it.' },
];

test('section writes its heading, the deeper ones and their blocks, up to the next heading of its level', () => {
  assert.equal(toMarkdown(doc, { section: 'install' }), '## Install\n\nGet it.\n\n### Mac\n\nUse brew.\n');
  const text = toPlainText(doc, { section: 'install' });
  for (const words of ['Install', 'Get it.', 'Mac', 'Use brew.']) assert.ok(text.includes(words), words);
  for (const words of ['Guide', 'Intro.', 'Run it.']) assert.ok(!text.includes(words), words);
  assert.equal(text, toPlainText(doc.slice(2, 6)));
});

test('the last section runs to the end, and an h1 takes in every h2 under it', () => {
  assert.equal(toMarkdown(doc, { section: 'use' }), '## Use\n\nRun it.\n');
  assert.equal(toMarkdown(doc, { section: 'guide' }), toMarkdown(doc));
});

test('a heading without an id is found by its anchor', () => {
  const plain = [{ type: 'heading', level: 2, text: 'Get Started' }, { type: 'paragraph', text: 'Go.' }, { type: 'h2', text: 'Next' }];
  assert.equal(toMarkdown(plain, { section: 'get-started' }), '## Get Started\n\nGo.\n');
});

test('an unknown key, or one naming no heading, writes nothing', () => {
  assert.equal(toMarkdown(doc, { section: 'nope' }), '');
  assert.equal(toPlainText(doc, { section: 'nope' }), '');
  assert.equal(toMarkdown([{ type: 'paragraph', id: 'p', text: 'x' }], { section: 'p' }), '');
});

test('round-trip refuses a section, and a section that is not a string is a TypeError', () => {
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', section: 'install' }), TypeError);
  for (const bad of [1, null, true, ['install']]) {
    assert.throws(() => toMarkdown(doc, { section: bad }), TypeError, String(bad));
    assert.throws(() => toPlainText(doc, { section: bad }), TypeError, String(bad));
  }
});

test('with headingIds a section keeps the anchor the whole doc gives its heading, a repeat its -2', () => {
  const twice = [
    { type: 'h2', text: 'Setup' },
    { type: 'paragraph', text: 'One.' },
    { type: 'h2', text: 'Setup' },
    { type: 'paragraph', text: 'Two.' },
  ];
  assert.equal(toMarkdown(twice, { section: 'setup-2', headingIds: true }), '## Setup {#setup-2}\n\nTwo.\n');
  assert.equal(toMarkdown(twice, { section: 'setup', headingIds: true }), '## Setup {#setup}\n\nOne.\n');
});
