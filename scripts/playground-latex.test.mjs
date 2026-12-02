// The playground's LaTeX tab: the doc as toLatex writes it, copied as LaTeX and downloaded as a .tex.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toLatex } from '@portable-doc/text';
import { copyOf, downloadOf, latexOf } from './playground/outputs.js';

const t = (value) => ({ type: 'text', value });
const doc = {
  title: 'Weekly note',
  blocks: [
    { type: 'heading', level: 2, content: [t('Intro')] },
    { type: 'paragraph', content: [t('Costs rose 5% this week.')] },
  ],
};

test('the LaTeX tab shows the whole article toLatex writes', () => {
  const latex = latexOf(doc);
  assert.equal(latex, toLatex(doc));
  assert.match(latex, /^\\documentclass\{article\}/);
  assert.match(latex, /\\title\{Weekly note\}/);
  assert.match(latex, /Costs rose 5\\% this week\./);
});

test('Download on the LaTeX tab saves a .tex named after the doc, and Copy copies it as LaTeX', () => {
  const view = { latex: latexOf(doc) };
  assert.deepEqual(downloadOf('latex', view, '{}', 'paper-surface.css', doc), { name: 'weekly-note.tex', type: 'text/x-tex;charset=utf-8', text: view.latex });
  assert.deepEqual(copyOf('latex', view, '{}'), { label: 'LaTeX', text: view.latex });
  assert.equal(downloadOf('latex', { latex: '' }, '{}', 'paper-surface.css', doc), null, 'nothing to save from an empty tab');
  assert.equal(copyOf('latex', { latex: '' }, '{}'), null, 'nothing to copy from an empty tab');
});
