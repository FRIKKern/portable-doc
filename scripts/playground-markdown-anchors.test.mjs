// The playground Markdown tab's Heading anchors checkbox: front matter, then each heading ending
// in {#anchor} as toMarkdown's headingIds writes it, the ids the React renderer gives, and the
// .md Download saves the same text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headingAnchors } from '@portable-doc/react';
import { downloadOf, markdownWithAnchors, outputsOf } from './playground/outputs.js';

const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'paragraph', text: 'One.' },
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'paragraph', text: 'Two.' },
  ],
};

test('markdownWithAnchors opens with front matter, then each heading ends in its anchor, -2 for a repeat', () => {
  assert.equal(markdownWithAnchors(doc), '---\ntitle: Guide\n---\n## Setup {#setup}\n\nOne.\n\n## Setup {#setup-2}\n\nTwo.\n');
});

test('the anchors are the ids headingAnchors gives the same doc', () => {
  const written = [...markdownWithAnchors(doc).matchAll(/\{#([^}]*)\}$/gm)].map((m) => m[1]);
  assert.deepEqual(written, headingAnchors(doc).map((h) => h.id));
});

test('it is the readable Markdown with anchors added, nothing else changed', () => {
  assert.equal(markdownWithAnchors(doc).replace(/ \{#[^}]*\}$/gm, ''), outputsOf(doc).markdown);
});

test('Download on the Markdown tab saves the anchored Markdown as the .md file', () => {
  const markdown = markdownWithAnchors(doc);
  assert.deepEqual(downloadOf('markdown', { markdown }, '{}', 'paper-surface.css', doc), { name: 'guide.md', type: 'text/markdown;charset=utf-8', text: markdown });
});
