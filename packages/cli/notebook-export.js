// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format ipynb`: a doc as a Jupyter notebook (nbformat 4.5) that opens and runs.
// Each run of prose is one Markdown cell, a heading opening a new one; code in the notebook's language is
// a code cell with no outputs; other code is its own fenced Markdown cell, terminal blocks fenced in the prose.
// Cell ids come from block ids (or the block's index), so a second export diffs cleanly.

import { toMarkdown } from '@portable-doc/text';
import { isHeading } from './block-walk.js';

const ALIASES = { py: 'python', python3: 'python', ipython: 'python', js: 'javascript', ts: 'typescript', jl: 'julia' };
const KERNELS = {
  python: { name: 'python3', display_name: 'Python 3', file_extension: '.py' },
  r: { name: 'ir', display_name: 'R', file_extension: '.r' },
  julia: { name: 'julia', display_name: 'Julia', file_extension: '.jl' },
  javascript: { name: 'javascript', display_name: 'JavaScript', file_extension: '.js' },
};

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
// The text without its closing line ends, cut in one walk back from the end: /\n+$/ tries a run of line ends
// again from each newline in it when something follows, a square in the run's length.
const trimEnd = (s) => {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
};
// The text without the - at either end, in one walk from each end: /-+$/ tries again from each - of a long
// run that something follows.
const trimDashes = (s) => {
  let start = 0;
  let end = s.length;
  while (start < end && s.charCodeAt(start) === 45) start++;
  while (end > start && s.charCodeAt(end - 1) === 45) end--;
  return s.slice(start, end);
};
// nbformat's source: its lines, each but the last ending in \n.
const lines = (text) => (text === '' ? [] : text.split(/(?<=\n)/));

/** A code language as the notebook names it: lower case, py as python, js as javascript. */
export const languageOf = (lang) => {
  const l = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  return ALIASES[l] ?? l;
};

/** The doc's most common top-level code language (the first seen wins a tie), else python. */
export function notebookLanguage(doc) {
  const counts = new Map();
  for (const b of blocksOf(doc)) {
    const l = isMap(b) && b.type === 'code' ? languageOf(b.lang) : '';
    if (l) counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  let best = 'python';
  let most = 0;
  for (const [l, n] of counts) if (n > most) [best, most] = [l, n];
  return best;
}

/**
 * The doc as a notebook object (JSON.stringify it to write the .ipynb). `language` is the notebook's
 * language, else notebookLanguage(doc); top-level code blocks in it become code cells. The doc's title is
 * metadata.title, which import reads back.
 */
export function toNotebook(doc, { language } = {}) {
  const lang = languageOf(language) || notebookLanguage(doc);
  const cells = [];
  const used = new Set();
  // Per base, the first n whose `${base}-${n}` is not yet known to be taken: an id once used stays used, so the
  // next block with that base goes on from there instead of trying 2, 3, … again, a square in the repeats.
  const nextOf = new Map();
  // A cell id nbformat allows (1 to 64 of A-Z a-z 0-9 - _), unique in the notebook.
  const idOf = (b, i) => {
    const raw = isMap(b) && typeof b.id === 'string' ? trimDashes(b.id.replace(/[^A-Za-z0-9_-]+/g, '-')).slice(0, 56) : '';
    const base = raw || `cell-${i}`;
    let id = base;
    if (used.has(id)) {
      let n = nextOf.get(base) ?? 2;
      while (used.has(`${base}-${n}`)) n++;
      id = `${base}-${n}`;
      nextOf.set(base, n + 1);
    }
    used.add(id);
    return id;
  };
  let run = null;
  const flush = () => {
    if (run === null) return;
    const md = trimEnd(toMarkdown(run.blocks));
    if (md.trim() !== '') cells.push({ cell_type: 'markdown', id: idOf(run.blocks[0], run.start), metadata: {}, source: lines(md) });
    run = null;
  };
  blocksOf(doc).forEach((b, i) => {
    const code = isMap(b) && b.type === 'code';
    if (code && typeof b.value === 'string' && languageOf(b.lang) === lang) {
      flush();
      cells.push({ cell_type: 'code', execution_count: null, id: idOf(b, i), metadata: {}, outputs: [], source: lines(trimEnd(b.value)) });
      return;
    }
    // A heading opens a new Markdown cell; code in another language is a fenced cell of its own.
    if (code || (isMap(b) && typeof b.type === 'string' && isHeading(b))) flush();
    if (run === null) run = { start: i, blocks: [] };
    run.blocks.push(b);
    if (code) flush();
  });
  flush();
  const kernel = KERNELS[lang] ?? { name: lang, display_name: lang.charAt(0).toUpperCase() + lang.slice(1) };
  const title = isMap(doc) && typeof doc.title === 'string' && doc.title.trim() ? doc.title.trim() : undefined;
  const metadata = {
    kernelspec: { display_name: kernel.display_name, language: lang, name: kernel.name },
    language_info: { name: lang, ...(kernel.file_extension ? { file_extension: kernel.file_extension } : {}) },
    ...(title ? { title } : {}),
  };
  return { cells, metadata, nbformat: 4, nbformat_minor: 5 };
}

/** The notebook's .ipynb text, indented as Jupyter writes it. */
export const toIpynb = (doc, options) => `${JSON.stringify(toNotebook(doc, options), null, 1)}\n`;
