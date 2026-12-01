import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const link = (text, href) => ({ type: 'text', value: text, marks: [{ type: 'link', attrs: { href } }] });
const para = (...content) => ({ type: 'paragraph', content });
const t = (value) => ({ type: 'text', value });

const doc = [
  para(t('Read '), link('the docs', 'https://example.com'), t(' and '), link('the guide', 'https://example.org/a')),
  para(t('Again: '), link('docs', 'https://example.com'), t('.')),
];

test('two links to one address share [1]', () => {
  assert.equal(
    toPlainText(doc, { links: 'notes' }),
    'Read the docs [1] and the guide [2]\n\nAgain: docs [1].\n\n[1] https://example.com\n[2] https://example.org/a\n',
  );
});

test('the default, inline and reference keep "text (url)"', () => {
  assert.match(toPlainText(doc), /the docs \(https:\/\/example\.com\)/);
  assert.equal(toPlainText(doc, { links: 'inline' }), toPlainText(doc));
  assert.equal(toPlainText(doc, { links: 'reference' }), toPlainText(doc));
});

test('an anchor link, a link that is its address and a link block', () => {
  const out = toPlainText(
    [
      para(link('Up', '#top'), t(' or '), link('https://example.net', 'https://example.net')),
      { type: 'action', label: 'Go', href: 'https://example.com' },
      { type: 'image', src: 'https://example.com/a.png', alt: 'A' },
    ],
    { links: 'notes' },
  );
  assert.equal(out, 'Up or https://example.net\n\nGo [1]\n\nImage: A (https://example.com/a.png)\n\n[1] https://example.com\n');
});

test('a doc with no links writes no notes', () => {
  assert.equal(toPlainText([para(t('Plain.'))], { links: 'notes' }), 'Plain.\n');
});

test('links: other throws TypeError', () => {
  for (const bad of ['refs', true, 1, null]) assert.throws(() => toPlainText(doc, { links: bad }), TypeError, String(bad));
});

test('Markdown ignores notes', () => {
  assert.equal(toMarkdown(doc, { links: 'notes' }), toMarkdown(doc));
  assert.deepEqual(toMarkdown(doc, { mode: 'round-trip', links: 'notes' }), toMarkdown(doc, { mode: 'round-trip' }));
});
