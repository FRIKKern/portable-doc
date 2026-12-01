import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toExcerpt, toMarkdown, toPlainText } from './index.js';

const doc = [
  { type: 'paragraph', text: 'Intro.' },
  { type: 'h2', text: 'Install' },
  { type: 'paragraph', text: 'Get it now.' },
  { type: 'h2', id: 'setup', text: 'Setup' },
  { type: 'paragraph', text: 'Set it up.' },
];

test("'install', '#install' and '/blocks/1' cut the same section", () => {
  const want = '## Install\n\nGet it now.\n';
  for (const section of ['install', '#install', '/blocks/1']) assert.equal(toMarkdown(doc, { section }), want, section);
  for (const section of ['setup', '#setup', '/blocks/3']) assert.equal(toMarkdown(doc, { section }), '## Setup\n\nSet it up.\n', section);
});

test("toPlainText and toExcerpt take '#install' too", () => {
  assert.equal(toPlainText(doc, { section: '#install' }), toPlainText(doc, { section: 'install' }));
  assert.ok(toPlainText(doc, { section: '#install' }).includes('Get it now.'));
  assert.equal(toExcerpt(doc, { words: 30, section: '#install' }), 'Get it now.');
  assert.equal(toExcerpt(doc, { words: 30, section: '/blocks/1' }), 'Get it now.');
});

test('an id wins over another heading's anchor', () => {
  const clash = [
    { type: 'h2', text: 'Setup' },
    { type: 'paragraph', text: 'By anchor.' },
    { type: 'h2', id: 'setup', text: 'Other' },
    { type: 'paragraph', text: 'By id.' },
  ];
  assert.equal(toMarkdown(clash, { section: 'setup' }), '## Other\n\nBy id.\n');
});

test("a pointer to a paragraph, one past the end and an unknown key give ''", () => {
  for (const section of ['/blocks/0', '/blocks/9', '/blocks/01', 'nope', '#nope']) {
    assert.equal(toMarkdown(doc, { section }), '', section);
    assert.equal(toExcerpt(doc, { words: 30, section }), '', section);
  }
});
