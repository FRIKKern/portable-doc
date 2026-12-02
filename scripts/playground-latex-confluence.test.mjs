// The playground's LaTeX and Confluence tabs: what each shows, what Copy puts on the clipboard,
// and what Download saves (.tex and .xml, named after the doc).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toConfluence, toLatex } from '@portable-doc/text';
import { confluenceOf, copyOf, downloadOf, latexOf } from './playground/outputs.js';

const doc = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Tides & times' },
    { type: 'paragraph', text: '50% of boats wait.' },
    { type: 'code', lang: 'sh', value: 'make tide' },
  ],
};

test('the LaTeX tab shows the article render --format latex prints, the Confluence tab its storage format', () => {
  const latex = latexOf(doc);
  assert.equal(latex, toLatex(doc));
  assert.ok(latex.startsWith('\\documentclass{article}\n'), latex);
  assert.match(latex, /50\\% of boats/);
  const confluence = confluenceOf(doc);
  assert.equal(confluence, toConfluence(doc));
  assert.match(confluence, /<h2>Tides &amp; times<\/h2>/);
  assert.match(confluence, /<ac:structured-macro ac:name="code"/);
});

test('Download on the LaTeX and Confluence tabs saves .tex and .xml named after the doc', () => {
  const view = { latex: latexOf(doc), confluence: confluenceOf(doc) };
  assert.deepEqual(downloadOf('latex', view, '{}', undefined, doc), { name: 'harbour-guide.tex', type: 'application/x-tex;charset=utf-8', text: view.latex });
  assert.deepEqual(downloadOf('confluence', view, '{}', undefined, doc), { name: 'harbour-guide.xml', type: 'application/xml;charset=utf-8', text: view.confluence });
  assert.equal(downloadOf('latex', { latex: '' }, '{}'), null, 'an empty tab saves nothing');
  assert.equal(downloadOf('confluence', {}, '{}'), null);
});

test('Copy on the LaTeX and Confluence tabs copies what the tab shows', () => {
  const view = { latex: latexOf(doc), confluence: confluenceOf(doc) };
  assert.deepEqual(copyOf('latex', view, '{}'), { label: 'LaTeX', text: view.latex });
  assert.deepEqual(copyOf('confluence', view, '{}'), { label: 'Confluence storage format', text: view.confluence });
  assert.equal(copyOf('latex', { latex: '' }, '{}'), null);
});
