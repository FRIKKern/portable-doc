// SPDX-License-Identifier: Apache-2.0
// render --format latex: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toLatex } from '../latex.js';

export const writer = {
  order: 50,
  format: {
    name: 'latex', writer: '@portable-doc/text toLatex', about: 'a LaTeX article; build one you did not write with pdflatex -no-shell-escape, openin_any=p and openout_any=p, in an empty folder, never lualatex',
    key: 'latex', mcp: true, options: ['omit_types', 'body'], flags: [], write: (doc, o) => toLatex(doc, o?.bibliography ? { bibliography: o.bibliography } : undefined),
    label: 'LaTeX', file: ['tex', 'application/x-tex;charset=utf-8'],
  },
  registry: [
    // The body of the article render --format latex prints; the preamble around it holds no words of the doc.
    { order: 30, name: 'LaTeX', package: '@portable-doc/text', export: 'toLatex', writes: 'latex', write: (blocks) => ({ output: toLatex(blocks, { body: true }) }) },
  ],
};
