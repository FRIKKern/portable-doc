// The playground's LaTeX and Confluence tabs: toLatex and toConfluence of the doc, copied as the
// tab shows them and downloaded as .tex and .xml, named after the doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { toConfluence, toLatex } from '@portable-doc/text';
import { confluenceOf, copyOf, downloadOf, latexOf } from './playground/outputs.js';

const t = (value) => ({ type: 'text', value });
const doc = {
  title: 'Weekly note',
  blocks: [
    { type: 'heading', level: 2, content: [t('Costs & rates')] },
    { type: 'paragraph', content: [t('50% of #3 shipped.')] },
    { type: 'code', lang: 'sh', value: 'make tide' },
  ],
};

test('the LaTeX tab shows toLatex of the doc, copies it and downloads it as .tex', () => {
  const view = { latex: latexOf(doc) };
  assert.equal(view.latex, toLatex(doc));
  assert.ok(view.latex.startsWith('\\documentclass{article}\n'), view.latex);
  assert.ok(view.latex.includes('50\\% of \\#3 shipped.'), view.latex);
  assert.deepEqual(downloadOf('latex', view, '{}', 'paper-surface.css', doc), { name: 'weekly-note.tex', type: 'text/x-tex;charset=utf-8', text: view.latex });
  assert.deepEqual(copyOf('latex', view, '{}'), { label: 'LaTeX', text: view.latex });
  assert.equal(downloadOf('latex', { latex: '' }, '{}', 'paper-surface.css', doc), null, 'nothing to save from an empty tab');
  assert.equal(copyOf('latex', { latex: '' }, '{}'), null);
});

test('the Confluence tab shows toConfluence of the doc, copies it and downloads it as .xml', () => {
  const view = { confluence: confluenceOf(doc) };
  assert.equal(view.confluence, toConfluence(doc));
  assert.match(view.confluence, /<h2>Costs &amp; rates<\/h2>/);
  assert.match(view.confluence, /ac:name="code"/);
  assert.deepEqual(downloadOf('confluence', view, '{}', 'paper-surface.css', doc), { name: 'weekly-note.xml', type: 'application/xml;charset=utf-8', text: view.confluence });
  assert.deepEqual(copyOf('confluence', view, '{}'), { label: 'Confluence storage format', text: view.confluence });
  assert.equal(downloadOf('confluence', { confluence: '' }, '{}', 'paper-surface.css', doc), null, 'nothing to save from an empty tab');
});

test('the output tabs list LaTeX and Confluence after Text, each with a panel', () => {
  const panes = fs.readFileSync(new URL('./playground/panes.jsx', import.meta.url), 'utf8');
  const tabs = [...panes.matchAll(/^ {2}\['([a-z]+)', '([^']+)'\],$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(tabs.slice(0, 7), [['render', 'Render'], ['html', 'HTML'], ['email', 'Email'], ['markdown', 'Markdown'], ['text', 'Text'], ['latex', 'LaTeX'], ['confluence', 'Confluence']]);
  assert.match(panes, /const sources = \{[^}]*\blatex, confluence \}/, 'each has a source panel');
});
