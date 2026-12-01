import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toExcerpt, toMarkdown, toPlainText } from './index.js';

// The keys a page link, outline --markdown and the MCP section tool write: an id, a bare or #anchor, a /blocks/<n> pointer.
const doc = [
  { type: 'h2', id: 'setup', text: 'Setup' },
  { type: 'paragraph', text: 'Clone it.' },
  { type: 'h2', text: 'Install' },
  { type: 'paragraph', text: 'Get it.' },
  { type: 'h2', text: 'Use' },
  { type: 'paragraph', text: 'Run it.' },
];

test('an anchor, the same anchor with a leading # and its /blocks/<n> pointer cut the same section', () => {
  assert.equal(toMarkdown(doc, { section: 'install' }), '## Install\n\nGet it.\n');
  assert.equal(toMarkdown(doc, { section: '#install' }), '## Install\n\nGet it.\n');
  assert.equal(toMarkdown(doc, { section: '/blocks/2' }), '## Install\n\nGet it.\n');
  assert.equal(toMarkdown(doc, { section: '#setup' }), '## Setup\n\nClone it.\n');
  assert.equal(toMarkdown(doc, { section: '/blocks/0' }), toMarkdown(doc, { section: 'setup' }));
});

test('toPlainText and toExcerpt take #anchor and /blocks/<n> too', () => {
  assert.equal(toPlainText(doc, { section: '#install' }), toPlainText(doc, { section: 'install' }));
  assert.ok(toPlainText(doc, { section: '#install' }).includes('Get it.'));
  assert.equal(toExcerpt(doc, { words: 10, section: '#install' }), 'Get it.');
  assert.equal(toExcerpt(doc, { words: 10, section: '/blocks/2' }), 'Get it.');
});

test('an id wins over an anchor', () => {
  const both = [{ type: 'h2', text: 'Install' }, { type: 'paragraph', text: 'First.' }, { type: 'h2', id: 'install', text: 'Later' }, { type: 'paragraph', text: 'Second.' }];
  assert.equal(toMarkdown(both, { section: 'install' }), '## Later\n\nSecond.\n');
});

test('a pointer at a paragraph, past the end or nested, and a key naming nothing, give an empty string', () => {
  for (const section of ['/blocks/1', '/blocks/9', '/blocks/02', '/blocks/2/blocks/0', 'nope', '#nope', '#']) {
    assert.equal(toMarkdown(doc, { section }), '', section);
    assert.equal(toPlainText(doc, { section }), '', section);
    assert.equal(toExcerpt(doc, { words: 10, section }), '', section);
  }
});
