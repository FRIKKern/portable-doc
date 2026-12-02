// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format ipynb`: a doc as a Jupyter notebook (nbformat 4.5). Prose as Markdown
// cells, code in the notebook's language as code cells with no outputs, so it opens and runs.

import { toMarkdown, toPlainText } from '@portable-doc/text';

// Short names a code block may give for a notebook language.
const ALIASES = { py: 'python', python3: 'python', js: 'javascript', ts: 'typescript', jl: 'julia', rb: 'ruby' };
// The kernel Jupyter installs for a language; any other is named after the language.
const KERNELS = {
  python: { name: 'python3', display_name: 'Python 3' },
  r: { name: 'ir', display_name: 'R' },
  julia: { name: 'julia', display_name: 'Julia' },
  javascript: { name: 'javascript', display_name: 'JavaScript (Node.js)' },
};
const EXTENSIONS = { python: '.py', r: '.r', julia: '.jl', javascript: '.js', typescript: '.ts', ruby: '.rb' };

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const langOf = (b) => {
  const l = typeof b.lang === 'string' ? b.lang : typeof b.language === 'string' ? b.language : '';
  const low = l.trim().toLowerCase();
  return ALIASES[low] ?? low;
};
const isCode = (b) => isMap(b) && b.type === 'code';

/** The doc's notebook language: the code language it uses most (the first on a tie), else python. */
export function notebookLanguage(doc) {
  const counts = new Map();
  for (const b of blocksOf(doc)) if (isCode(b) && langOf(b)) counts.set(langOf(b), (counts.get(langOf(b)) ?? 0) + 1);
  let best = 'python';
  let most = 0;
  for (const [lang, n] of counts) if (n > most) [best, most] = [lang, n];
  return best;
}

/** `text` as nbformat's source list: one string per line, each but the last ending in its newline. */
export const sourceLines = (text) => (text === '' ? [] : text.split(/(?<=\n)/));

// A cell id nbformat 4.5 takes (1 to 64 of letters, digits, - and _), from a block's id or its index.
const cellId = (block, index) => {
  const raw = isMap(block) && typeof block.id === 'string' ? block.id.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) : '';
  return raw || `cell-${index}`;
};

/**
 * A doc as a Jupyter notebook object (nbformat 4.5). Each run of other blocks is one Markdown cell
 * (as toMarkdown writes it), a heading starting a new one; each code block in `language` (the doc's
 * most used code language when not given, else python) is a code cell with no outputs; a code block
 * in another language, or none, is a Markdown cell of its own holding its fence. Cell ids come from
 * the first block's id, else its index, so a second export diffs cleanly. The title goes in metadata.
 */
export function toNotebook(doc, { language } = {}) {
  const lang = language ? ALIASES[language.toLowerCase()] ?? language.toLowerCase() : notebookLanguage(doc);
  const cells = [];
  const used = new Set();
  const id = (block, index) => {
    const base = cellId(block, index);
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base.slice(0, 60)}-${n}`;
    used.add(key);
    return key;
  };
  let run = null;
  const flush = () => {
    if (!run) return;
    const text = toMarkdown({ blocks: run.blocks }).replace(/\s+$/, '');
    if (text) cells.push({ cell_type: 'markdown', id: id(run.blocks[0], run.index), metadata: {}, source: sourceLines(text) });
    run = null;
  };
  blocksOf(doc).forEach((b, i) => {
    if (isCode(b) && langOf(b) === lang) {
      flush();
      const text = (typeof b.value === 'string' ? b.value : toPlainText([b])).replace(/\n+$/, '');
      cells.push({ cell_type: 'code', execution_count: null, id: id(b, i), metadata: {}, outputs: [], source: sourceLines(text) });
      return;
    }
    // A heading starts a new cell, and a fenced block in another language stands as a cell of its own.
    if (isCode(b) || (isMap(b) && b.type === 'heading')) flush();
    if (!run) run = { index: i, blocks: [] };
    run.blocks.push(b);
    if (isCode(b)) flush();
  });
  flush();
  const kernel = KERNELS[lang] ?? { name: lang, display_name: lang.charAt(0).toUpperCase() + lang.slice(1) };
  const title = isMap(doc) && typeof doc.title === 'string' && doc.title.trim() ? doc.title.trim() : isMap(doc) && isMap(doc.meta) && typeof doc.meta.title === 'string' && doc.meta.title.trim() ? doc.meta.title.trim() : undefined;
  const metadata = {
    kernelspec: { ...kernel, language: lang },
    language_info: { name: lang, ...(EXTENSIONS[lang] ? { file_extension: EXTENSIONS[lang] } : {}) },
    ...(title ? { title } : {}),
  };
  return { cells, metadata, nbformat: 4, nbformat_minor: 5 };
}

/** The notebook's text as Jupyter writes it: JSON indented by one space, a newline at the end. */
export const notebookText = (doc, options) => `${JSON.stringify(toNotebook(doc, options), null, 1)}\n`;
