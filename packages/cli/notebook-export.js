// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format ipynb`: a doc as a Jupyter notebook (nbformat 4.5), prose as Markdown
// cells and the code in the notebook's language as code cells, so it opens and runs. No Node built-ins.

import { toMarkdown } from '@portable-doc/text';

const ALIASES = { py: 'python', python3: 'python', js: 'javascript', node: 'javascript', ts: 'typescript', jl: 'julia' };
const KERNELS = {
  python: { kernel: 'python3', display: 'Python 3', ext: '.py', mime: 'text/x-python' },
  r: { kernel: 'ir', display: 'R', ext: '.r', mime: 'text/x-r-source' },
  julia: { kernel: 'julia', display: 'Julia', ext: '.jl', mime: 'application/julia' },
  javascript: { kernel: 'javascript', display: 'JavaScript (Node.js)', ext: '.js', mime: 'application/javascript' },
  typescript: { kernel: 'tslab', display: 'TypeScript', ext: '.ts', mime: 'text/typescript' },
};

/** A code language as one lower-case name: py and python3 are python. */
export const languageOf = (lang) => {
  const l = typeof lang === 'string' ? lang.trim().split(/\s/)[0].toLowerCase() : '';
  return ALIASES[l] ?? l;
};

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc !== null && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : []);
const isBlock = (b) => b !== null && typeof b === 'object' && !Array.isArray(b);
const codeText = (b) => (typeof b.value === 'string' ? b.value : Array.isArray(b.value) ? b.value.map((n) => (typeof n === 'string' ? n : typeof n?.value === 'string' ? n.value : '')).join('') : '');

/** The doc's most common code language among its top-level code blocks (the first seen on a tie), else python. */
export function mainLanguage(doc) {
  const count = new Map();
  for (const b of blocksOf(doc)) {
    const l = isBlock(b) && b.type === 'code' ? languageOf(b.lang) : '';
    if (l) count.set(l, (count.get(l) ?? 0) + 1);
  }
  let best = 'python';
  let most = 0;
  for (const [l, n] of count) if (n > most) [best, most] = [l, n];
  return best;
}

/** A cell's text as nbformat's list of lines, each but the last ending in its newline. */
export const sourceLines = (text) => (text === '' ? [] : text.split(/(?<=\n)/));

/**
 * The doc as an nbformat 4.5 notebook object. Each top-level code block in `language` (default the
 * doc's most common, else python) is a code cell with no outputs; each run of other blocks is one
 * Markdown cell, as toMarkdown writes it readably, a heading starting a new cell; code in another
 * language and each terminal block are a Markdown cell of their own, fenced. A cell's id is its first block's id (letters,
 * digits, - and _, up to 64), else cell-<index of that block>, so a second export diffs cleanly.
 */
export function toNotebook(doc, { language } = {}) {
  const lang = languageOf(language) || mainLanguage(doc);
  const cells = [];
  const used = new Set();
  const idFor = (b, i) => {
    const own = isBlock(b) && typeof b.id === 'string' ? b.id.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 64) : '';
    let id = own && !used.has(own) ? own : `cell-${i}`;
    for (let n = 2; used.has(id); n++) id = `cell-${i}-${n}`;
    used.add(id);
    return id;
  };
  let run = [];
  let start = 0;
  const flush = () => {
    const text = run.length ? toMarkdown(run).replace(/\n+$/, '') : '';
    if (text !== '') cells.push({ cell_type: 'markdown', id: idFor(run[0], start), metadata: {}, source: sourceLines(text) });
    run = [];
  };
  blocksOf(doc).forEach((b, i) => {
    if (isBlock(b) && b.type === 'code' && languageOf(b.lang) === lang) {
      flush();
      cells.push({ cell_type: 'code', id: idFor(b, i), metadata: {}, execution_count: null, source: sourceLines(codeText(b).replace(/\n+$/, '')), outputs: [] });
      return;
    }
    const alone = isBlock(b) && (b.type === 'code' || b.type === 'terminal');
    if (alone || (isBlock(b) && b.type === 'heading')) flush();
    if (!run.length) start = i;
    run.push(b);
    if (alone) flush();
  });
  flush();
  const k = KERNELS[lang];
  const metadata = {
    kernelspec: { name: k?.kernel ?? lang, display_name: k?.display ?? lang, language: lang },
    language_info: { name: lang, ...(k ? { file_extension: k.ext, mimetype: k.mime } : {}) },
  };
  const title = [doc?.title, doc?.meta?.title].find((t) => typeof t === 'string' && t.trim());
  if (title) metadata.title = title.trim();
  return { nbformat: 4, nbformat_minor: 5, metadata, cells };
}

/** The notebook as the JSON text Jupyter writes: one-space indent, a newline at the end. */
export const notebookText = (doc, options) => `${JSON.stringify(toNotebook(doc, options), null, 1)}\n`;
