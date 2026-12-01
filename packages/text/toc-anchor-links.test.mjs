import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const doc = [
  { type: 'toc', items: [{ text: 'Get started' }, { text: 'Own link', anchor: 'x' }] },
  { type: 'heading', level: 2, text: 'Get started' },
];

test('with headingIds, a toc item without an anchor links to its heading', () => {
  const md = toMarkdown(doc, { headingIds: true });
  assert.match(md, /^- \[Get started\]\(#get-started\)$/m);
  assert.match(md, /^## Get started \{#get-started\}$/m);
});

test('an item with its own anchor links to it, with or without headingIds', () => {
  assert.match(toMarkdown(doc, { headingIds: true }), /^- \[Own link\]\(#x\)$/m);
  assert.match(toMarkdown(doc), /^- \[Own link\]\(#x\)$/m);
});

test('without headingIds the item is plain text; plain text output is unchanged', () => {
  assert.match(toMarkdown(doc), /^- Get started$/m);
  assert.equal(toPlainText(doc, { headingIds: true }), toPlainText(doc));
});
