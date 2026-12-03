// SPDX-License-Identifier: Apache-2.0
// Quarto (.qmd), read by import before the Markdown import. One pass over the lines writes Markdown
// the import reads, and the blocks it gives then take the cells' labels and captions:
//   ```{python} (or {r}, {julia}, {ojs},       a code block of that lang. The #| key: value lines at its
//   {r setup, include=FALSE})                   top (//| and %%| too) leave the code and are read:
//     #| label: fig-x                            the block's id
//     #| fig-cap: or tbl-cap: words             a figure of the block, the words its caption, the id on it
//     #| echo: false                            one notice: Quarto shows the cell's output, not its code
//   @fig-x, @sec-x, @tbl-x (any Quarto prefix)  [fig-x](#fig-x): a link to the block with that id
//   --- front matter                            its plain keys read as readMarkdown reads them; author's
//                                               - name: items a list of the names; a key holding a map
//                                               (format:, execute:) or nothing left out, one notice naming them
// ::: {.callout-note} divs are the Pandoc pass's (pandoc-import.js), {#sec-x} heading ids headingAttrs'.
// A cell is never run and no output is made up; nothing is fetched and no file is read. Each line read
// is charged on the import's meter (import-work.js); where it runs out the rest stays as written and
// the Markdown import keeps it as plain text.

import { frontMatter } from './front-matter.js';
import { readMarkdown } from './heading-attrs.js';
import { meterFor } from './import-work.js';
import { codeSpans } from './liquid-import.js';

/** The code of the notice that a cell has #| echo: false: Quarto would show its output, not its code. */
export const QUARTO_ECHO_FALSE = 'quarto_echo_false';
/** The code of the notice that front matter keys holding a map (format:, execute:) or nothing were left out: `keys` names them. */
export const QUARTO_FRONT_MATTER_DROPPED = 'quarto_front_matter_dropped';

const CELL = /^([ \t]*)(`{3,}|~{3,})[ \t]*\{([A-Za-z][\w+-]*)(?:[ \t,][^{}]*)?\}[ \t]*$/;
const FENCE = /^[ \t]*(`{3,}|~{3,})/;
const OPTION = /^[ \t]*(?:#|\/\/|%%)\|[ \t]?([\w-]+):[ \t]*(.*?)[ \t]*$/;
const KEY = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/;
const REF = /(?<![\w@\\])@(fig|tbl|sec|eq|lst|thm|lem|cor|prp|cnj|def|exm|exr|sol|rem)-([\w-]*\w)/gi;
const ID = /^[\w.:-]+$/;
// Written as a cell's fence title, so its block is found after the parse; never left in the doc.
const MARK = '\uE000qmd-';

const unquote = (v) => (/^(["']).*\1$/.test(v) ? v.slice(1, -1) : v);
const closes = (line, f) => line.trim().length >= f.len && [...line.trim()].every((c) => c === f.char);

/** `line` with its @prefix-label references as links to #prefix-label; none in inline code. */
function refs(line) {
  if (!line.includes('@')) return line;
  const spans = codeSpans(line);
  return line.replace(REF, (all, kind, name, i) => (spans.some(([a, b]) => a <= i && i < b) ? all : `[${kind}-${name}](#${kind.toLowerCase()}-${name})`));
}

/**
 * Quarto Markdown as { markdown, from, cells, notices }: the Markdown the import reads, `from[k]` the
 * source line (from 1) of its line k + 1, `cells[n]` what the fence titled MARK + n carries
 * ({ id, caption, echo, line, lines }) and the front matter notice. `meter` is the import's.
 */
export function quartoToMarkdown(md, meter) {
  const lines = md.split(/\r\n?|\n/);
  const front = lines[0]?.trimEnd() === '---' ? frontMatter(md).lines : 0;
  const out = [];
  const from = [];
  const cells = [];
  const notices = [];
  const dropped = [];
  const emit = (s, at) => {
    out.push(s);
    from.push(at + 1);
  };
  let fence = null; // an open fence or cell: { char, len }
  let cell = null; // a cell whose #| lines are being read: { at, s, indent, char, len, lang, raw, opts }
  let key = null; // a front matter key whose lines are being read: { name, at, raw, names, map }

  const endKey = () => {
    if (!key) return;
    if (!key.map && key.raw.some((l) => /^\s*-\s/.test(l.s))) for (const l of key.raw) emit(l.s, l.at);
    else if (/^authors?$/.test(key.name) && key.names.length) {
      emit(`${key.name}:`, key.at);
      for (const n of key.names) emit(`  - ${n.s}`, n.at);
    } else dropped.push(key.name);
    key = null;
  };
  const endCell = () => {
    const { opts } = cell;
    const id = ID.test(opts.get('label') ?? '') ? opts.get('label') : undefined;
    const caption = opts.get('fig-cap') || opts.get('tbl-cap') || undefined;
    const echo = opts.get('echo')?.toLowerCase() !== 'false';
    const marked = id || caption || !echo;
    if (marked) cells.push({ id, caption, echo, line: cell.at + 1, lines: cell.raw.length + 1 });
    emit(`${cell.indent}${cell.char.repeat(cell.len)}${cell.lang}${marked ? ` title="${MARK}${cells.length - 1}"` : ''}`, cell.at);
    fence = { char: cell.char, len: cell.len };
    cell = null;
  };

  let at = 0;
  for (; at < lines.length && !(at >= meter.stop || meter.over); at++) {
    const line = lines[at];
    meter.spend(line.length + 1);
    if (at > 0 && at < front - 1) {
      const m = KEY.exec(line);
      if (m) endKey();
      if (m && m[2] === '') key = { name: m[1], at, raw: [{ s: line, at }], names: [], map: false };
      else if (m && m[2].startsWith('{')) dropped.push(m[1]);
      else if (!m && key) {
        key.raw.push({ s: line, at });
        const name = /^\s*-\s+name:\s*(.+)$/.exec(line);
        if (name) key.names.push({ s: name[1].trim(), at });
        if (name || (line.trim() && !/^\s*-\s+(?!.*:\s)/.test(line))) key.map = true;
      } else emit(line, at);
      continue;
    }
    if (at === front - 1) endKey();
    if (cell) {
      const m = OPTION.exec(line);
      if (m) {
        cell.opts.set(m[1].toLowerCase(), unquote(m[2]));
        cell.raw.push(line);
        continue;
      }
      endCell();
    }
    if (fence) {
      emit(line, at);
      if (closes(line, fence)) fence = null;
      continue;
    }
    const c = CELL.exec(line);
    if (c) {
      cell = { at, indent: c[1], char: c[2][0], len: c[2].length, lang: c[3].toLowerCase(), raw: [], opts: new Map() };
      continue;
    }
    const f = FENCE.exec(line);
    if (f) fence = { char: f[1][0], len: f[1].length };
    emit(f ? line : refs(line), at);
  }
  if (at < lines.length) {
    // Stopped: a cell waiting for its options and the rest as written; the parse keeps it as plain text.
    meter.stop = out.length;
    if (key) for (const l of key.raw) emit(l.s, l.at);
    if (cell) [lines[cell.at], ...cell.raw].forEach((s, k) => emit(s, cell.at + k));
    for (; at < lines.length; at++) emit(lines[at], at);
  } else {
    endKey();
    if (cell) endCell();
  }
  if (dropped.length) notices.push({ code: QUARTO_FRONT_MATTER_DROPPED, path: '/blocks', line: 1, lines: front, keys: dropped });
  return { markdown: out.join('\n'), from, cells, notices };
}

/**
 * Quarto Markdown (.qmd) as readMarkdown reads Markdown, with the cells, references and front matter
 * quartoToMarkdown reads: { blocks, notices, work, front? }, its notices first, each line a line of
 * the .qmd. Never throws: should the pass throw, the text reads as Markdown.
 */
export function readQuarto(qmd, limits) {
  const text = typeof qmd === 'string' ? qmd : '';
  const meter = meterFor(limits);
  let pass;
  try {
    pass = quartoToMarkdown(text, meter);
  } catch {
    return readMarkdown(text, meterFor(meter.limits));
  }
  const read = readMarkdown(pass.markdown, meter);
  const back = (n) => {
    const line = pass.from[n.line - 1];
    if (typeof n.line !== 'number' || !line) return n;
    const last = typeof n.lines === 'number' ? pass.from[Math.min(n.line + n.lines - 2, pass.from.length - 1)] : undefined;
    return last >= line ? { ...n, line, lines: last - line + 1 } : { ...n, line };
  };
  // Each marked cell's block takes its id and caption; one an earlier block has as its id stays without.
  const ids = new Set();
  const marked = [];
  const walk = (v, path) => {
    meter.spend(1);
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}/${i}`));
    if (!v || typeof v !== 'object') return;
    if (typeof v.filename === 'string' && v.filename.startsWith(MARK)) marked.push({ block: v, path });
    else if (typeof v.id === 'string') ids.add(v.id);
    for (const [k, x] of Object.entries(v)) if (x && typeof x === 'object') walk(x, `${path}/${k}`);
  };
  walk(read.blocks, '');
  const notices = [];
  for (const { block, path } of marked) {
    const cell = pass.cells[Number(block.filename.slice(MARK.length))];
    delete block.filename;
    if (!cell) continue;
    const id = cell.id && !ids.has(cell.id) ? cell.id : undefined;
    if (id) ids.add(id);
    if (cell.caption) {
      const child = { ...block };
      for (const k of Object.keys(block)) delete block[k];
      Object.assign(block, { type: 'figure', ...(id ? { id } : {}), caption: cell.caption, child });
    } else if (id) block.id = id;
    if (!cell.echo) notices.push({ code: QUARTO_ECHO_FALSE, path: `/blocks${path}`, line: cell.line, lines: cell.lines, ...(id ? { id } : {}) });
  }
  return { ...read, notices: [...pass.notices, ...notices, ...read.notices.map(back)] };
}
