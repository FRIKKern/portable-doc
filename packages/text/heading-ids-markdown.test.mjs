import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchors } from '../cli/anchors.js';
import { toMarkdown, toPlainText } from './index.js';

const doc = [
  { type: 'heading', level: 1, text: 'Install' },
  { type: 'paragraph', text: 'Body.' },
  { type: 'h2', text: 'Install' },
  { type: 'heading', level: 2, id: 'setup', text: 'Set it up' },
  { type: 'heading', level: 3, content: [{ type: 'text', value: 'Café & tea' }] },
];

test('each heading ends in its anchor, -2 for a repeat, its own id first', () => {
  assert.equal(
    toMarkdown(doc, { headingIds: true }),
    '# Install {#install}\n\nBody.\n\n## Install {#install-2}\n\n## Set it up {#setup}\n\n### Café & tea {#café-tea}\n',
  );
});

test('the anchors are the ones the React renderer writes (packages/cli/anchors.js)', () => {
  const headings = doc.filter((b) => b.type !== 'paragraph').map((b) => ({ id: b.id, text: b.text ?? b.content[0].value }));
  const written = [...toMarkdown(doc, { headingIds: true }).matchAll(/\{#([^}]*)\}$/gm)].map((m) => m[1]);
  assert.deepEqual(written, anchors(headings));
});

test('without the option, or with false, headings carry no anchor; offsets still apply', () => {
  assert.equal(toMarkdown(doc, { headingIds: false }), toMarkdown(doc));
  assert.doesNotMatch(toMarkdown(doc), /\{#/);
  assert.match(toMarkdown(doc, { headingIds: true, headingOffset: 1 }), /^## Install \{#install\}$/m);
});

test('plain text ignores it', () => {
  assert.equal(toPlainText(doc, { headingIds: true }), toPlainText(doc));
});

test('round-trip with headingIds, or a value that is not a boolean, throws', () => {
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', headingIds: true }), TypeError);
  assert.equal(typeof toMarkdown(doc, { mode: 'round-trip', headingIds: false }).markdown, 'string');
  for (const bad of ['true', 1, null, {}]) assert.throws(() => toMarkdown(doc, { headingIds: bad }), TypeError, String(bad));
});
