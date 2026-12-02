// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format ipynb`: a doc written as a Jupyter notebook (nbformat 4.5), so a
// tutorial opens and runs. Each run of prose is one Markdown cell, each code block in the notebook's
// language one code cell, any other code or terminal block a Markdown cell of its own as a fence.

import { toMarkdown, toPlainText } from '@portable-doc/text';
import { isHeading } from './block-walk.js';

// Kernels Jupyter installs under these names; any other language uses its own name.
const KERNELS = {
  python: { name: 'python3', display_name: 'Python 3', file_extension: '.py' },
  r: { name: 'ir', display_name: 'R', file_extension: '.r' },
  julia: { name: 'julia', display_name: 'Julia', file_extension: '.jl' },
  javascript: { name: 'javascript', display_name: 'JavaScript (Node.js)', file_extension: '.js' },
  typescript: { name: 'tslab', display_name: 'TypeScript', file_extension: '.ts' },
};
const ALIASES = { py: 'python', python3: 'python', ipython: 'python', js: 'javascript', node: 'javascript', ts: 'typescript', jl: 'julia' };

/** A code language as the notebook names it: lower case, a short alias spelled out. */
export const languageOf = (lang) => {
  const l = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  return ALIASES[l] ?? l;
};

const isMap = (b) => b !== null && typeof b === 'object' && !Array.isArray(b);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const langOf = (b) => languageOf(b.lang ?? b.language);
const trimEnd = (s) => s.replace(/\n+$/, '');
/** Text as nbformat keeps it: one string per line, each but the last ending in its newline. */
const lines = (s) => (s === '' ? [] : s.split(/(?<=\n)/));

/** The language most of the doc's top-level code blocks are in, the first seen on a tie; else python. */
export function mainLanguage(doc) {
  const counts = new Map();
  for (const b of blocksOf(doc)) if (isMap(b) && b.type === 'code' && langOf(b)) counts.set(langOf(b), (counts.get(langOf(b)) ?? 0) + 1);
  let best = 'python';
  let most = 0;
  for (const [lang, n] of counts) if (n > most) [best, most] = [lang, n];
  return best;
}

// A cell id nbformat 4.5 allows (1 to 64 of A-Z a-z 0-9 - _), from the block's id, else its index.
const cellId = (block, index, taken) => {
  const own = isMap(block) && typeof block.id === 'string' ? block.id.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 64) : '';
  const base = own.replace(/^-+|-+$/g, '') || `cell-${index}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base.slice(0, 60)}-${n}`;
  taken.add(id);
  return id;
};

/**
 * The doc as a notebook object (nbformat 4.5). `language` is the notebook's language (mainLanguage of
 * the doc when not given): its code blocks become code cells, with no outputs. Each run of other
 * blocks, a heading starting a new one, is one Markdown cell written by toMarkdown; a code block in
 * another language or a terminal block is a Markdown cell of its own, fenced. Cell ids come from the
 * block ids (the first block's for a Markdown cell), else the block's index, so a second export of
 * the same doc gives the same notebook.
 */
export function toNotebook(doc, { language } = {}) {
  const lang = languageOf(language) || mainLanguage(doc);
  const blocks = blocksOf(doc);
  const cells = [];
  const taken = new Set();
  let run = [];
  const markdown = (list, at) => {
    const source = trimEnd(toMarkdown(list));
    if (source.trim() !== '') cells.push({ cell_type: 'markdown', id: cellId(list[0], at, taken), metadata: {}, source: lines(source) });
  };
  const flush = () => {
    if (run.length) markdown(run.map((r) => r.block), run[0].index);
    run = [];
  };
  blocks.forEach((block, index) => {
    if (!isMap(block)) return;
    if (block.type === 'code' && lang && langOf(block) === lang) {
      flush();
      cells.push({ cell_type: 'code', execution_count: null, id: cellId(block, index, taken), metadata: {}, outputs: [], source: lines(trimEnd(typeof block.value === 'string' ? block.value : toPlainText([block]))) });
    } else if (block.type === 'code' || block.type === 'terminal') {
      flush();
      markdown([block], index);
    } else {
      if (typeof block.type === 'string' && isHeading(block)) flush();
      run.push({ block, index });
    }
  });
  flush();
  const kernel = KERNELS[lang] ?? { name: lang, display_name: lang };
  const title = isMap(doc) && typeof doc.title === 'string' && doc.title.trim() ? doc.title.trim() : undefined;
  const metadata = {
    kernelspec: { name: kernel.name, display_name: kernel.display_name, language: lang },
    language_info: { name: lang, ...(kernel.file_extension ? { file_extension: kernel.file_extension } : {}) },
    ...(title ? { title } : {}),
  };
  return { cells, metadata, nbformat: 4, nbformat_minor: 5 };
}

/** The notebook's text, as Jupyter writes it: JSON indented by one space, ending in a newline. */
export const notebookText = (doc, options) => `${JSON.stringify(toNotebook(doc, options), null, 1)}\n`;
