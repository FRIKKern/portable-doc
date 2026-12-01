import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const link = (text, href) => ({ type: 'text', value: text, marks: [{ type: 'link', attrs: { href } }] });
const para = (...content) => ({ type: 'paragraph', content });
const t = (value) => ({ type: 'text', value });

const doc = [
  para(t('Read '), link('the docs', 'https://example.com'), t(' and '), link('the guide', 'https://example.org/guide')),
  para(t('Again: '), link('docs', 'https://example.com'), t('.')),
];

test('two links to one address share [1]', () => {
  assert.equal(
    toPlainText(doc, { links: 'notes' }),
    'Read the docs [1] and the guide [2]\n\nAgain: docs [1].\n\n[1] https://example.com\n[2] https://example.org/guide\n',
  );
});

test("the default and 'inline' write text (url)", () => {
  assert.equal(toPlainText(doc, { links: 'inline' }), toPlainText(doc));
  assert.match(toPlainText(doc), /the docs \(https:\/\/example\.com\)/);
});

test('an anchor link stays its label; a link whose text is its address gets no number', () => {
  const out = toPlainText([para(link('Top', '#top'), t(' or '), link('https://example.com', 'https://example.com'))], { links: 'notes' });
  assert.equal(out, 'Top or https://example.com\n');
});

test('a link block numbers its address too', () => {
  const out = toPlainText([{ type: 'action', label: 'Go', href: 'https://example.com' }, para(link('docs', 'https://example.com'))], { links: 'notes' });
  assert.equal(out, 'Go [1]\n\ndocs [1]\n\n[1] https://example.com\n');
});

test('a doc with no links writes no notes', () => {
  assert.equal(toPlainText([para(t('Plain.'))], { links: 'notes' }), 'Plain.\n');
});

test('links: other throws TypeError', () => {
  for (const bad of ['refs', 'Notes', true, 1, null]) assert.throws(() => toPlainText(doc, { links: bad }), TypeError, String(bad));
  // Markdown's own value is ignored, so one options object serves both writers.
  assert.equal(toPlainText(doc, { links: 'reference' }), toPlainText(doc));
});

test('Markdown ignores the option', () => {
  assert.equal(toMarkdown(doc, { links: 'notes' }), toMarkdown(doc));
  assert.equal(typeof toMarkdown(doc, { mode: 'round-trip', links: 'notes' }).markdown, 'string');
});
