// The playground's LaTeX tab (toLatex, the whole article) and its .tex download and copy.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { toLatex } from '@portable-doc/text';
import { copyOf, downloadOf, latexSourceOf } from './playground/outputs.js';

const doc = {
  title: 'Field notes',
  blocks: [
    { type: 'heading', level: 2, text: 'Costs & rates' },
    { type: 'paragraph', text: '50% of #3' },
    { type: 'equation', display: true, tex: 'a^2 + b^2 = c^2' },
  ],
};

test('the LaTeX tab shows the whole article as toLatex writes it', () => {
  const tex = latexSourceOf(doc);
  assert.equal(tex, toLatex(doc));
  assert.ok(tex.startsWith('\\documentclass{article}\n'), tex);
  assert.ok(tex.includes('\\subsection{Costs \\& rates}') && tex.includes('50\\% of \\#3'), tex);
});

test('Download on the LaTeX tab saves a .tex named after the title; Copy takes the same text', () => {
  const view = { latex: latexSourceOf(doc) };
  assert.deepEqual(downloadOf('latex', view, '{}', 'paper-surface.css', doc), { name: 'field-notes.tex', type: 'application/x-tex;charset=utf-8', text: toLatex(doc) });
  assert.deepEqual(copyOf('latex', view, '{}'), { label: 'LaTeX', text: view.latex });
  assert.equal(downloadOf('latex', { latex: '' }, '{}', 'paper-surface.css', doc), null, 'nothing to save from an empty tab');
});

test('the LaTeX tab sits beside Markdown, Text and Email in the output tabs', () => {
  const panes = readFileSync(new URL('./playground/panes.jsx', import.meta.url), 'utf8');
  const tabs = [...panes.matchAll(/^\s*\['([a-z]+)', '([^']+)'\],$/gm)].map((m) => m[2]);
  for (const label of ['Email', 'Markdown', 'Text', 'LaTeX']) assert.ok(tabs.includes(label), `no ${label} tab in ${tabs}`);
});
