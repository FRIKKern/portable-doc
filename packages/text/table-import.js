// SPDX-License-Identifier: Apache-2.0
// A note's raw HTML <table> (a README writes one for colspan or alignment) as a table block. The
// HTML block must be one <table>, with or without <thead>, <tbody> and <tfoot>. The first <thead>
// row, else a first row of only <th> cells, is the head; <tfoot> rows come last, as a browser shows
// them. Each cell's inline HTML (<a>, <b>, <code>, <br>, ...) is read as inline nodes as any inline
// HTML is (inline-html.js). A column's first align (align="…" or style text-align) sets it, on each
// of its cells as { content, align }. A colspan or rowspan cell is spread over empty cells, and one in
// the body is kept as the table's spans too. A table with a nested table, a list, a block element in
// a cell, or words outside its cells is not read.

import { BLOCK_TAGS, inline, merge, parser, text, tree } from './from-markdown-inline.js';
import { NO_IMG_ALT } from './inline-html.js';
import { str } from './util.js';

/** The code of the notice that a raw HTML table is kept as its words, and `why`. */
export const HTML_TABLE_KEPT_AS_TEXT = 'html_table_kept_as_text';
/** The code of the notice that a raw HTML table's colspan or rowspan cells were spread over empty cells, not kept as spans. */
export const HTML_TABLE_SPANS_SPREAD = 'html_table_spans_spread';

// A comment, or a tag with its attributes, quoted values skipped (title="a>b").
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const ATTR = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const LIST = /^(?:ul|ol|li|dl|dt|dd|menu|dir)$/;
// Block tags, and the tags whose text is not HTML, hold no inline run.
const BLOCK = new RegExp(`^(?:pre|script|style|textarea|${BLOCK_TAGS.join('|')})$`);
const SECTIONS = new Set(['thead', 'tbody', 'tfoot']);
const RANK = { thead: 0, body: 1, tbody: 1, tfoot: 2 };
const ALIGNS = new Set(['left', 'center', 'right']);
// A span past this spreads no further: a short note never grows a huge grid.
const MAX_SPAN = 100;
// A table whose grid (rows × widest row, spans spread) passes this many cells stays as its words:
// spans in a short note could else ask for hundreds of millions of cells.
const MAX_CELLS = 100_000;

// Single-pass HTML attribute character reference decoder: decimal/hex numeric refs with optional
// trailing semicolon and arbitrary leading zeros, plus HTML5 named refs; never double-decodes.
const ENTITY = /&(?:#(?:[xX]([0-9a-fA-F]+)|([0-9]+));?|([a-zA-Z][a-zA-Z0-9]{1,31};))/g;

function decodeCodePoint(digits, hex) {
  const trimmed = digits.replace(/^0+/, '');
  if (!trimmed || trimmed.length > (hex ? 6 : 7)) return '\uFFFD';
  const cp = parseInt(trimmed, hex ? 16 : 10);
  if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '\uFFFD';
  return String.fromCodePoint(cp);
}

const decode = (s) =>
  s.replace(ENTITY, (ref, hex, dec) => (hex ? decodeCodePoint(hex, true) : dec ? decodeCodePoint(dec, false) : parser.utils.unescapeAll(ref)));

function attrsOf(raw) {
  const out = {};
  for (const a of str(raw).matchAll(ATTR)) out[a[1].toLowerCase()] ??= decode(a[2] ?? a[3] ?? a[4] ?? '');
  return out;
}

const asked = (v) => (/^\s*\d+\s*$/.test(v ?? '') ? Number(v) : 1);
const span = (v) => Math.min(Math.max(asked(v), 1), MAX_SPAN);

function alignOf(attrs) {
  const style = /(?:^|;)\s*text-align\s*:\s*([a-z]+)/i.exec(attrs.style ?? '');
  const value = str(style?.[1] ?? attrs.align).trim().toLowerCase();
  return ALIGNS.has(value) ? value : null;
}

// A cell's HTML is read by the Markdown inline parser for its tags and entities, but its words are
// HTML text, not Markdown: each character that would start Markdown markup is backslash-escaped,
// so *a*, `c` and [d](e) in a cell stay those words. Tags, comments and bare addresses (which
// linkify reads as written) are left as they are, and so is an underscore inside a word.
const LITERAL = /(<!--[\s\S]*?-->|<\/?[a-z][a-z0-9-]*(?:[^>"']|"[^"]*"|'[^']*')*>|(?:https?:\/\/|www\.)[^\s<]*)|[\\`*_[\]~!]/gi;
const wordChar = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
const literal = (html) =>
  html.replace(LITERAL, (m, keep, at, s) => (keep !== undefined ? keep : m === '_' && wordChar(s[at - 1]) && wordChar(s[at + 1]) ? m : `\\${m}`));

// A cell's words with the space at its two edges dropped, as a browser shows them.
function trimmed(nodes) {
  const out = [...nodes];
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return merge(out);
}

/**
 * The rows of one HTML <table> as [{ section, group, cells: [{ th, html, attrs }] }], or { why }
 * when it holds what a table block cannot ('nested_table', 'list', 'block', 'text_outside_cells'),
 * or null when the HTML is not one table. Empty <tr> rows are kept here so a row fully covered by
 * a rowspan above survives into grid resolution.
 */
function rowsOf(html) {
  const src = str(html).trim();
  if (!/^<table(?=[\s>])/i.test(src) || !/<\/table\s*>$/i.test(src)) return null;
  const rows = [];
  let section = 'body';
  let group = 0;
  let row = null;
  let cell = null;
  let opened = false;
  let closed = false;
  let last = 0;
  for (const m of src.matchAll(TAG)) {
    const between = src.slice(last, m.index);
    last = m.index + m[0].length;
    if (closed) return null; // more after the table's end: not one table
    if (cell) cell.html += between;
    else if (between.trim()) return { why: 'text_outside_cells' };
    if (m[2] === undefined) {
      if (cell) cell.html += m[0]; // a comment
      continue;
    }
    const close = m[1] === '/';
    const name = m[2].toLowerCase();
    if (name === 'table') {
      if (close) closed = true;
      else if (opened) return { why: 'nested_table' };
      opened = true;
      cell = null;
      continue;
    }
    if (cell) {
      // A cell ends at its close, or where the next cell, row or section starts.
      if (name !== 'td' && name !== 'th' && name !== 'tr' && !SECTIONS.has(name)) {
        if (LIST.test(name)) return { why: 'list' };
        if (BLOCK.test(name)) return { why: 'block' };
        cell.html += m[0];
        continue;
      }
      cell = null;
    }
    if (SECTIONS.has(name)) {
      section = close ? 'body' : name;
      group++;
      row = null;
    } else if (name === 'tr') {
      row = close ? null : { section, group, cells: [] };
      if (row) rows.push(row);
    } else if (name === 'td' || name === 'th') {
      if (close) continue;
      if (!row) rows.push((row = { section, group, cells: [] }));
      cell = { th: name === 'th', html: '', attrs: attrsOf(m[3]) };
      row.cells.push(cell);
    } else if (name !== 'col' && name !== 'colgroup') {
      return { why: LIST.test(name) ? 'list' : BLOCK.test(name) ? 'block' : 'text_outside_cells' };
    }
  }
  if (!closed) return null;
  return rows.some((r) => r.cells.length) ? rows : null;
}

// The merged cells kept as the table's spans: [{ row, col, rowspan?, colspan? }], row and col from 0
// over the body rows, as the writers read them; covered cells stay empty. One cut at its row group's
// last row or at MAX_SPAN is kept as cut unless cut to 1×1; one in the head row, or one whose cells
// another cell or an emitted span holds, is only spread. Either way `spread` says so, for the
// notice. Only emitted spans mark `taken`.
function spansOf(merged, grid, width, top, groupEnd, groupSrcEnd) {
  const taken = new Uint8Array(grid.length * width);
  const spans = [];
  let spread = false;
  for (const m of merged) {
    const left = groupEnd.get(m.group) - m.r;
    const rs = Math.min(m.rs, left);
    const cut = m.cut || (m.toEnd ? groupSrcEnd.get(m.group) - m.srcR > MAX_SPAN : rs < m.rs);
    if (m.r < top) {
      if (cut || rs > 1 || m.cs > 1) spread = true;
      continue;
    }
    if (cut) spread = true;
    if (rs <= 1 && m.cs <= 1) continue;
    let clear = true;
    for (let r = m.r; r < m.r + rs && clear; r++) {
      for (let c = m.c; c < m.c + m.cs && clear; c++) {
        if (taken[r * width + c] || ((r !== m.r || c !== m.c) && grid[r][c])) clear = false;
      }
    }
    if (!clear) {
      spread = true;
      continue;
    }
    for (let r = m.r; r < m.r + rs; r++) {
      for (let c = m.c; c < m.c + m.cs; c++) taken[r * width + c] = 1;
    }
    spans.push({ row: m.r - top, col: m.c, ...(rs > 1 ? { rowspan: rs } : {}), ...(m.cs > 1 ? { colspan: m.cs } : {}) });
  }
  return { spans, spread };
}

/**
 * An HTML block's one <table> as { table, spread } (`table.spans` for its body's merged cells,
 * `spread` when a colspan or rowspan cell was only spread over empty cells), { why } when it stays as today's words ('too_big' when its grid would
 * pass MAX_CELLS), or null when it is no table.
 * `level` is the table's value level (as from-markdown.js table() counts it) and `past` gets
 * `past: true` when marks past MAX_VALUE_DEPTH are kept as text. `imgAlt`: an <img> in a cell may
 * show its alt (inline-html.js IMG_ALT); else it reads as before.
 */
export function htmlTable(html, level, past = undefined, imgAlt = false) {
  const read = rowsOf(html);
  if (!read || read.why) return read;
  // thead first and tfoot last, as a browser shows them; source order within each.
  const ordered = read.map((r, i) => ({ r, i })).sort((a, b) => RANK[a.r.section] - RANK[b.r.section] || a.i - b.i).map((x) => x.r);
  // The grid: each row's cells by column, null where a span spreads. Each row group confines its
  // own rowspans; an empty <tr> is kept only when a rowspan in the same group covers it.
  const grid = [];
  const groupEnd = new Map(); // group id → exclusive end row index in grid
  const groupSrcEnd = new Map(); // group id → exclusive end row index in ordered (before empty-row clipping)
  let pending = []; // per column, the rows a rowspan above still covers in the current group
  let prevGroup = null;
  let firstRow = null;
  const merged = []; // each colspan or rowspan cell: { r, srcR, c, rs, cs, toEnd, cut, group }
  let cells = 0;
  let width = 0;
  for (let i = 0; i < ordered.length; i++) {
    const r = ordered[i];
    groupSrcEnd.set(r.group, i + 1);
    if (r.group !== prevGroup) {
      pending = [];
      prevGroup = r.group;
    }
    if (!r.cells.length && !pending.length) continue;
    firstRow ??= r;
    const out = [];
    let c = 0;
    const fill = () => {
      while (pending[c] > 0) {
        pending[c]--;
        out.push(null);
        c++;
      }
    };
    for (const cell of r.cells) {
      fill();
      const rawCols = asked(cell.attrs.colspan);
      const rawDown = asked(cell.attrs.rowspan);
      const cols = span(cell.attrs.colspan);
      // Per HTML Standard, rowspan="0" spans to the end of its row group (capped at MAX_SPAN).
      const toEnd = rawDown === 0;
      const down = toEnd ? MAX_SPAN : span(cell.attrs.rowspan);
      if (cols > 1 || down > 1) merged.push({ r: grid.length, srcR: i, c, rs: down, cs: cols, toEnd, cut: rawCols > MAX_SPAN || rawDown > MAX_SPAN, group: r.group });
      if (c + cols > MAX_CELLS) return { why: 'too_big' };
      for (let k = 0; k < cols; k++) {
        out.push(k ? null : cell);
        if (down > 1) pending[c + k] = down - 1;
      }
      c += cols;
    }
    for (; c < pending.length; c++) {
      if (pending[c] > 0) pending[c]--;
      out.push(null);
    }
    while (pending.length && !pending.at(-1)) pending.pop();
    grid.push(out);
    groupEnd.set(r.group, grid.length);
    cells += out.length;
    width = Math.max(width, out.length);
    if (cells > MAX_CELLS || grid.length * width > MAX_CELLS) return { why: 'too_big' };
  }
  const hasHead = firstRow.section === 'thead' || (firstRow.section !== 'tfoot' && firstRow.cells.every((c) => c.th));
  const aligns = Array.from({ length: width }, (_, j) => grid.map((r) => (r[j] ? alignOf(r[j].attrs) : null)).find((a) => a) ?? null);
  // A head cell is at level + 2 (head, cell), a row's at level + 3 (rows, row, cell); { content } is one more.
  const cellOf = (cell, j, at) => {
    const align = aligns[j] === 'left' ? null : aligns[j];
    const content = cell ? trimmed(inline(tree(parser.parseInline(literal(cell.html), imgAlt ? {} : { [NO_IMG_ALT]: true })), at + (align ? 1 : 0), past)) : [];
    return align ? { content, align } : content;
  };
  const row = (r, at) => Array.from({ length: width }, (_, j) => cellOf(r[j] ?? null, j, at));
  const rows = (hasHead ? grid.slice(1) : grid).map((r) => row(r, level + 3));
  const { spans, spread } = spansOf(merged, grid, width, hasHead ? 1 : 0, groupEnd, groupSrcEnd);
  const table = hasHead ? { type: 'table', head: row(grid[0], level + 2), rows } : { type: 'table', rows };
  return { table: spans.length ? { ...table, spans } : table, spread };
}
