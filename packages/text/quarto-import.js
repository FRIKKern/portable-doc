// SPDX-License-Identifier: Apache-2.0
// A Quarto document (.qmd): Pandoc Markdown with YAML front matter, executable cells and cross-references.
// One pass over the lines, before the Markdown import, writes what the import reads, each line where its
// source line was, so every notice keeps its line:
//   --- front matter ---         each top-level key that reads as plain front matter is the doc's title or
//                                meta (importMeta: title, author, date, lang, ...); an author list of
//                                `- name: X` entries as their names; nested keys (format:, execute:) dropped,
//                                one notice naming them. Its lines are left blank.
//   ```{python} with #| lines    a ```python fence: the #| lines are taken off the code and read as options:
//                                label the block's id, fig-cap or tbl-cap a figure's caption around it,
//                                echo: false one notice, any other option one notice naming it. A cell is
//                                never run, and no output is made up for it.
//   @sec-x, @fig-x, ...          a #link to the block with that id ({#sec-x} headings already give theirs).
// ::: {.callout-note} divs and the rest of Pandoc's Markdown are the Markdown import's (pandoc-import.js).
// Every line read is charged its bytes on the import's meter (import-work.js); where it runs out the pass
// stops, the lines from there are left as written and the import keeps them as plain text.

import { frontMatter } from './front-matter.js';
import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { meterFor } from './import-work.js';
import { codeSpans } from './liquid-import.js';

/** The code of the notice that a cell has echo: false: Quarto hides its code, the doc shows it. */
export const QUARTO_CELL_HIDDEN = 'quarto_cell_hidden';
/** The code of the notice that a cell's #| options other than label, fig-cap, tbl-cap and echo were dropped. */
export const QUARTO_OPTIONS_DROPPED = 'quarto_options_dropped';
/** The code of the notice that front matter keys that are not plain text (format:, execute:) were dropped. */
export const QUARTO_KEYS_DROPPED = 'quarto_keys_dropped';

const FENCE = /^([ \t]*)(`{3,}|~{3,})(.*)$/;
const CELL = /^\{([A-Za-z][\w+.-]*)[^}]*\}[ \t]*$/;
const OPTION = /^[ \t]*#\|[ \t]?(.*)$/;
const KEY = /^([A-Za-z_][\w-]*)[ \t]*:(.*)$/;
const REF = /(?<![\w@.\\/])@((?:fig|tbl|sec|lst|eq|thm|lem|cor|prp|cnj|def|exm|exr|sol|rem)-[\w-]*\w)/g;
const MARK = /^(.*)::quarto-cell-(\d+)$/;
const KEPT = new Set(['label', 'fig-cap', 'tbl-cap', 'echo']);
const unquote = (v) => v.trim().replace(/^(["'])(.*)\1$/, '$2');

// The front matter's top-level keys read one by one: { title?, meta, dropped }.
function readFront(lines) {
  const meta = {};
  const dropped = [];
  let title;
  for (let i = 0; i < lines.length; ) {
    let end = i + 1;
    while (end < lines.length && (lines[end].trim() === '' || /^[ \t]/.test(lines[end]))) end++;
    const group = lines.slice(i, end);
    const key = KEY.exec(group[0])?.[1];
    i = end;
    if (!key) continue;
    // A Quarto author list ({ name, affiliation } entries) as its names.
    const names = key === 'author' ? group.slice(1).map((l) => /^\s*(?:-\s*)?name:\s*(.+)$/.exec(l)?.[1]).filter(Boolean) : [];
    const text = names.length ? [`author:`, ...names.map((n) => `  - ${n}`)] : group;
    const keys = frontMatter(`---\n${text.join('\n')}\n---\n`).keys;
    if (!keys) dropped.push(key);
    else if (key === 'title') title = keys.title;
    else Object.assign(meta, keys);
  }
  return { title, meta, dropped };
}

// A line's @prefix-label references as Markdown links to #label, leaving inline code as written.
function linkRefs(line) {
  if (!line.includes('@')) return line;
  const spans = codeSpans(line);
  return line.replace(REF, (ref, label, at) => (spans.some(([a, b]) => at >= a && at < b) ? ref : `[${ref}](#${label})`));
}

/**
 * The pass: { markdown, cells, title, meta, notices }. `cells[n]` holds the options of the cell whose
 * fence it wrote as ```lang::quarto-cell-n, and the line (from 1) of its fence.
 */
export function quartoToMarkdown(text, meter) {
  const lines = text.split(/\r\n?|\n/);
  const out = lines.slice();
  const cells = [];
  const notices = [];
  let front = { title: undefined, meta: {}, dropped: [] };
  let stop = meter.stop;
  let k = 0;
  const charge = (i) => {
    if (i >= stop || !meter.spend(lines[i].length + 1)) stop = Math.min(stop, i);
    return i < stop;
  };
  if (lines[0] === '---') {
    let end = 1;
    while (end < lines.length && charge(end) && lines[end] !== '---' && lines[end] !== '...') end++;
    if (end < lines.length && end < stop) {
      front = readFront(lines.slice(1, end));
      for (let i = 0; i <= end; i++) out[i] = '';
      if (front.dropped.length) notices.push({ code: QUARTO_KEYS_DROPPED, path: '/blocks', line: 1, lines: end + 1, keys: front.dropped, fix: 'Quarto render settings have no place in a doc; add a plain key: text line to keep one' });
      k = end + 1;
    }
  }
  let fence = null;
  for (; k < lines.length && charge(k); k++) {
    const m = FENCE.exec(lines[k]);
    if (fence) {
      if (m && m[2][0] === fence[0] && m[2].length >= fence.length && m[3].trim() === '') fence = null;
      continue;
    }
    if (!m) {
      out[k] = linkRefs(lines[k]);
      continue;
    }
    fence = m[2];
    const cell = m[2][0] === '`' ? CELL.exec(m[3].trim()) : null;
    if (!cell) continue;
    const lang = cell[1];
    if (lang === 'mermaid') {
      out[k] = `${m[1]}${m[2]}mermaid`;
      continue;
    }
    // The cell's #| lines: options, taken off its code. The fence opens again on the last of them.
    const options = new Map();
    let last = k;
    while (last + 1 < lines.length && OPTION.test(lines[last + 1]) && charge(last + 1)) {
      last++;
      const opt = KEY.exec(OPTION.exec(lines[last])[1]);
      if (opt && !options.has(opt[1])) options.set(opt[1], unquote(opt[2]));
    }
    // Out of budget among the options: the cell, its fence line too, is left as written.
    if (last + 1 < lines.length && last + 1 >= stop) {
      stop = k;
      break;
    }
    for (let i = k; i < last; i++) out[i] = '';
    out[last] = `${m[1]}${m[2]}${lang}::quarto-cell-${cells.length}`;
    cells.push({ lang, options, line: k + 1, lines: last - k + 1 });
    k = last;
  }
  meter.stop = Math.min(meter.stop, stop);
  for (let i = stop; i < lines.length; i++) out[i] = lines[i];
  return { markdown: out.join('\n'), cells, title: front.title, meta: front.meta, notices };
}

// Each code block a cell wrote: its lang back, its label its id (a label some block already has is
// left off), its fig-cap or tbl-cap a figure's caption around it, and the notices its options give.
// Every value visited is charged on the meter.
function applyCells(blocks, cells, meter, notices) {
  const ids = new Set();
  const found = [];
  // Walk with parents, so a captioned cell's block can be put inside a figure where it sits.
  const stack = [{ value: blocks, path: '/blocks', depth: 0 }];
  while (stack.length) {
    const { value, path, depth, parent, key } = stack.pop();
    meter.spend(1);
    if (!value || typeof value !== 'object') continue;
    if (typeof value.id === 'string') ids.add(value.id);
    const mark = !Array.isArray(value) && value.type === 'code' && typeof value.lang === 'string' ? MARK.exec(value.lang) : null;
    if (mark) found.push({ block: value, path, depth, parent, key, cell: cells[Number(mark[2])], lang: mark[1] });
    const entries = Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value);
    for (let i = entries.length - 1; i >= 0; i--) {
      const [k, child] = entries[i];
      if (child && typeof child === 'object') stack.push({ value: child, path: `${path}/${k}`, depth: depth + 1, parent: value, key: k });
    }
  }
  const used = new Set();
  for (const { block, path, depth, parent, key, cell, lang } of found) {
    block.lang = lang;
    if (!cell || used.has(cell)) continue;
    used.add(cell);
    const where = { path, line: cell.line, lines: cell.lines };
    const { options } = cell;
    const label = options.get('label');
    const caption = options.get('fig-cap') || options.get('tbl-cap');
    const id = label && !ids.has(label) ? label : undefined;
    if (id) ids.add(id);
    // validate walks blocks 100 deep; a figure adds two levels (figure, child).
    if (caption && depth < 180) parent[key] = { type: 'figure', ...(id ? { id } : {}), caption, child: block };
    else if (id) block.id = id;
    if (/^false$/i.test(options.get('echo') ?? '')) notices.push({ code: QUARTO_CELL_HIDDEN, ...where, fix: 'Quarto hides this code (echo: false); delete the block to hide it here too' });
    const dropped = [...options.keys()].filter((name) => !KEPT.has(name));
    if (dropped.length) notices.push({ code: QUARTO_OPTIONS_DROPPED, ...where, options: dropped.slice(0, 20), count: dropped.length });
  }
}

/**
 * A Quarto document (.qmd) as { doc, notices }: its front matter as title and meta (importMeta), its
 * cells as code blocks (never run, no outputs), their label as id and fig-cap or tbl-cap as a figure's
 * caption, @sec-x and @fig-x as #links, the rest as the Markdown import reads Pandoc's Markdown. Every
 * part draws on the import's one meter (`limits`, or a meter). Never throws.
 */
export function fromQuarto(text, limits = undefined) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  let pass;
  try {
    pass = quartoToMarkdown(src, meter);
  } catch {
    pass = { markdown: src, cells: [], title: undefined, meta: {}, notices: [] };
  }
  const read = readMarkdown(pass.markdown, meter);
  const notices = [...pass.notices];
  applyCells(read.blocks, pass.cells, meter, notices);
  const { title: frontTitle, ...frontMeta } = read.front?.keys ?? {};
  const title = pass.title ?? frontTitle;
  const meta = { ...frontMeta, ...pass.meta };
  const doc = importMeta({ ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { doc, notices: [...notices, ...read.notices] };
}
