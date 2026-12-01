import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const doc = { title: 'Guide', meta: { date: '2026-12-01', words: 120 }, blocks: [{ type: 'paragraph', text: 'Body.' }] };

test('readable Markdown opens with the title and each meta key it can hold, as round-trip writes them', () => {
  const md = toMarkdown(doc, { frontMatter: true });
  assert.equal(md, "---\ntitle: Guide\ndate: '2026-12-01'\nwords: 120\n---\nBody.\n");
  assert.ok(md.startsWith(toMarkdown(doc, { mode: 'round-trip' }).markdown.split('Body.')[0]));
});

test('a meta value front matter cannot hold is left out', () => {
  assert.doesNotMatch(toMarkdown({ ...doc, meta: { words: { n: 120 } } }, { frontMatter: true }), /words/);
});

test('without the option, or with false, the output is unchanged', () => {
  assert.equal(toMarkdown(doc), 'Body.\n');
  assert.equal(toMarkdown(doc, { frontMatter: false }), toMarkdown(doc));
  assert.equal(toMarkdown(doc.blocks, { frontMatter: true }), 'Body.\n');
});

test('plain text ignores it; round-trip always writes front matter', () => {
  assert.equal(toPlainText(doc, { frontMatter: true }), toPlainText(doc));
  assert.deepEqual(toMarkdown(doc, { mode: 'round-trip', frontMatter: false }), toMarkdown(doc, { mode: 'round-trip' }));
});

test('a value that is not a boolean throws', () => {
  for (const bad of ['yes', 1, null, {}]) assert.throws(() => toMarkdown(doc, { frontMatter: bad }), TypeError, String(bad));
});
