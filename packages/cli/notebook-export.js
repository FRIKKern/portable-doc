// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format ipynb`: a doc as a Jupyter notebook (nbformat 4.5), the way back from
// notebook-read.js. Prose as Markdown cells, code in the notebook's language as code cells that run.

import { toMarkdown } from '@portable-doc/text';

const ALIASES = { py: 'python', python3: 'python', js: 'javascript', ts: 'typescript', jl: 'julia', sh: 'bash', shell: 'bash' };
const KERNELS = {
  python: { kernel: ['python3', 'Python 3'], info: { name: 'python', file_extension: '.py', mimetype: 'text/x-python' } },
  r: { kernel: ['ir', 'R'], info: { name: 'R', file_extension: '.r', mimetype: 'text/x-r-source' } },
  julia: { kernel: ['julia', 'Julia'], info: { name: 'julia', file_extension: '.jl', mimetype: 'application/julia' } },
  javascript: { kernel: ['javascript', 'JavaScript (Node.js)'], info: { name: 'javascript', file_extension: '.js', mimetype: 'application/javascript' } },
  typescript: { kernel: ['tslab', 'TypeScript'], info: { name: 'typescript', file_extension: '.ts', mimetype: 'text/typescript' } },
  bash: { kernel: ['bash', 'Bash'], info: { name: 'bash', file_extension: '.sh', mimetype: 'text/x-sh' } },
};

/** A code language as one name: lower case, py and python3 as python, js as javascript. */
export const languageOf = (lang) => {
  const l = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  return ALIASES[l] ?? l;
};

const isBlock = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []).filter(isBlock);
const sourceOf = (b) => (Array.isArray(b.value) ? b.value.map((n) => (typeof n === 'string' ? n : typeof n?.value === 'string' ? n.value : '')).join('') : typeof b.value === 'string' ? b.value : '');

/** The most common code language among the doc's top-level code blocks (the first on a tie), else python. */
export function mainLanguage(doc) {
  const counts = new Map();
  for (const b of blocksOf(doc)) if (b.type === 'code' && languageOf(b.lang) && languageOf(b.lang) !== 'text') counts.set(languageOf(b.lang), (counts.get(languageOf(b.lang)) ?? 0) + 1);
  let best = 'python';
  let most = 0;
  for (const [lang, n] of counts) if (n > most) [best, most] = [lang, n];
  return best;
}

// nbformat's lines: each keeps its \n but the last; no text, no lines.
const lines = (text) => (text === '' ? [] : text.split(/(?<=\n)/));
const trimEnd = (s) => s.replace(/\n+$/, '');

// A cell id nbformat 4.5 takes (1 to 64 of A-Z a-z 0-9 - _), from the block's id or its place, unique.
function idMaker() {
  const seen = new Set();
  return (block, index) => {
    const own = typeof block.id === 'string' ? block.id.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 56) : '';
    const base = own || `cell-${index}`;
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
    seen.add(id);
    return id;
  };
}

// A terminal right after a code cell is that cell's output, as import made it: untitled stdout, else stderr.
const isOutput = (b) => b.type === 'terminal' && Array.isArray(b.children) && b.children.length === 1 && b.children[0]?.type === 'code';

/**
 * The doc as a notebook's JSON text: one Markdown cell per run of other blocks (readable toMarkdown, each
 * heading starting a new cell, each code block in another language or terminal a fenced cell of its own),
 * one code cell per code block in `language` (default the doc's most common, else python), no outputs but
 * the terminals import made of them. Cell ids come from the block ids, else their place, so a second
 * export diffs cleanly; the doc's title is the notebook's metadata.title.
 */
export function toNotebook(doc, { language } = {}) {
  const lang = languageOf(language) || mainLanguage(doc);
  const known = KERNELS[lang] ?? { kernel: [lang, lang.charAt(0).toUpperCase() + lang.slice(1)], info: { name: lang } };
  const idFor = idMaker();
  const cells = [];
  let run = [];
  let last = null;
  const markdown = (blocks, at) => ({ cell_type: 'markdown', id: idFor(blocks[0], at), metadata: {}, source: lines(trimEnd(toMarkdown(blocks))) });
  const flush = () => {
    if (run.length) cells.push(markdown(run.map(([b]) => b), run[0][1]));
    run = [];
  };
  blocksOf(doc).forEach((b, i) => {
    if (b.type === 'code' && languageOf(b.lang) === lang) {
      flush();
      last = { cell_type: 'code', id: idFor(b, i), metadata: {}, execution_count: null, source: lines(trimEnd(sourceOf(b))), outputs: [] };
      cells.push(last);
      return;
    }
    if (last && isOutput(b)) {
      last.outputs.push({ output_type: 'stream', name: b.title ? 'stderr' : 'stdout', text: lines(`${trimEnd(sourceOf(b.children[0]))}\n`) });
      return;
    }
    last = null;
    if (b.type === 'heading') flush();
    if (b.type === 'code' || b.type === 'terminal') {
      flush();
      cells.push(markdown([b], i));
      return;
    }
    run.push([b, i]);
  });
  flush();
  const title = !Array.isArray(doc) && typeof doc?.title === 'string' && doc.title.trim() ? doc.title.trim() : undefined;
  const metadata = {
    kernelspec: { name: known.kernel[0], display_name: known.kernel[1], language: lang },
    language_info: known.info,
    ...(title ? { title } : {}),
  };
  return `${JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata, cells }, null, 1)}\n`;
}
