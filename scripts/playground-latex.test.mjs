// The playground's LaTeX tab: the doc as portable-doc render --format latex prints it, copied as LaTeX and downloaded as a .tex.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toLatex } from '@portable-doc/text';
import { copyOf, downloadOf, latexOf } from './playground/outputs.js';

const doc = { title: 'Field notes', blocks: [{ type: 'heading', level: 2, text: 'Costs & rates' }, { type: 'paragraph', text: '50% of #3' }] };

test('the LaTeX tab shows the whole article toLatex writes', () => {
  const latex = latexOf(doc);
  assert.equal(latex, toLatex(doc));
  assert.ok(latex.startsWith('\\documentclass{article}\n'), latex);
  for (const part of ['\\title{Field notes}', '\\subsection{Costs \\& rates}', '50\\% of \\#3', '\\end{document}\n']) assert.ok(latex.includes(part), part);
});

test('Download on the LaTeX tab saves a .tex named after the doc, and Copy copies it as LaTeX', () => {
  const view = { latex: latexOf(doc) };
  assert.deepEqual(downloadOf('latex', view, '{}', 'paper-surface.css', doc), { name: 'field-notes.tex', type: 'text/x-tex;charset=utf-8', text: view.latex });
  assert.deepEqual(copyOf('latex', view, '{}'), { label: 'LaTeX', text: view.latex });
  assert.equal(downloadOf('latex', { latex: '' }, '{}', 'paper-surface.css', doc), null);
  assert.equal(copyOf('latex', { latex: '' }, '{}'), null);
});
