// SPDX-License-Identifier: Apache-2.0
// A note's raw HTML <table> (a README writes one for colspan or alignment) as a table block. The
// HTML block must be one <table>, with or without <thead>, <tbody> and <tfoot>. The first <thead>
// row, else a first row of only <th> cells, is the head; <tfoot> rows come last, as a browser shows
// them. Each cell's inline HTML (<a>, <b>, <code>, <br>, ...) is read as inline nodes as any inline
// HTML is (inline-html.js), its tags and text as a browser's tokenizer reads them: Markdown in a
// cell is its words, and markup left open ends the table. A column's first align (align="…" or
// style text-align) sets it, on each of its cells as { content, align }. A colspan or rowspan cell
// is spread over empty cells, and one in the body is kept as the table's spans too. A table with a
// nested table, a list, a block element in a cell, or words outside its cells is not read.

import { BLOCK_TAGS, inline, merge, parser, text, tree } from './from-markdown-inline.js';
import { NO_IMG_ALT, opensUnlikeBody } from './inline-html.js';
import { foreignStart, foreignStep, inForeignContent } from './raw-html-scanner.js';
import { str } from './util.js';

/** The code of the notice that a raw HTML table is kept as its words, and `why`. */
export const HTML_TABLE_KEPT_AS_TEXT = 'html_table_kept_as_text';
/** The code of the notice that a raw HTML table's colspan or rowspan cells were spread over empty cells, not kept as spans. */
export const HTML_TABLE_SPANS_SPREAD = 'html_table_spans_spread';

// Main's reading, kept for a table a browser may read from inside a tag an earlier block left open
// (AFTER_OPEN): a comment, or a tag with its attributes, quoted values skipped (title="a>b"); in a
// cell, tags, comments and bare addresses kept and the rest escaped as literal() does.
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const LITERAL = /(<!--[\s\S]*?-->|<\/?[a-z][a-z0-9-]*(?:[^>"']|"[^"]*"|'[^']*')*>|(?:https?:\/\/|www\.)[^\s<]*)|[\\`*_[\]~!]/gi;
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

// The table's HTML as a browser's tokenizer reads it (HTML Standard 13.2.5): text, comments and
// tags, a tag ending at its first '>' outside a quoted value. Each is { at, end } with `tag`
// ({ name, close, attrs }) for a tag, or `text` ([from, to]) for a <![CDATA[…]]> in <svg> or <math>
// (foreignStep: where it is sure), whose words a browser shows; elsewhere one is a comment. As
// { toks, open }: `open` is where a comment, tag or quoted value is left open (else -1). A browser
// reads all the rest of the block into it, and on past its end, so none of the rest shows.
const WS = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
const ALPHA = /[a-z]/i;

/** The index of the '>' that ends the tag whose name starts at j, or -1 if it is left open. */
function tagEnd(s, j) {
  while (j < s.length && !WS(s[j]) && s[j] !== '/' && s[j] !== '>') j++;
  for (;;) {
    // Before an attribute's name: a '/' not before '>' is skipped, as a browser does.
    while (j < s.length && (WS(s[j]) || s[j] === '/')) j++;
    if (j >= s.length) return -1;
    if (s[j] === '>') return j;
    // Its name: the first character may be anything else ('=' or a quote too), the rest up to
    // space, '/', '>' or '='.
    j++;
    while (j < s.length && !WS(s[j]) && s[j] !== '/' && s[j] !== '>' && s[j] !== '=') j++;
    while (j < s.length && WS(s[j])) j++;
    if (s[j] !== '=') continue;
    j++;
    while (j < s.length && WS(s[j])) j++;
    const q = s[j];
    if (q === '"' || q === "'") {
      const close = s.indexOf(q, j + 1);
      if (close === -1) return -1;
      j = close + 1;
    } else {
      while (j < s.length && !WS(s[j]) && s[j] !== '>') j++;
    }
  }
}

function htmlTokens(s) {
  const out = [];
  const next = { '-->': -2, '--!>': -2 }; // the last finds of each comment end, so the scan stays linear
  const find = (what, from) => {
    if (next[what] !== -1 && next[what] < from) next[what] = s.indexOf(what, from);
    return next[what];
  };
  const foreign = foreignStart();
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) break;
    const c = s[lt + 1] ?? '';
    let end;
    let tag = null;
    let text = null;
    if (inForeignContent(foreign) && s.startsWith('<![CDATA[', lt)) {
      const close = s.indexOf(']]>', lt + 9);
      if (close === -1) return { toks: out, open: lt }; // its text runs on: read as hidden, a loss
      text = [lt + 9, close];
      end = close + 3;
    } else if (s.startsWith('<!--', lt)) {
      // <!--> and <!---> end at once; else the first --> or --!>.
      if (s[lt + 4] === '>') end = lt + 5;
      else if (s.startsWith('->', lt + 4)) end = lt + 6;
      else {
        const a = find('-->', lt + 4);
        const b = find('--!>', lt + 4);
        if (a === -1 && b === -1) return { toks: out, open: lt };
        end = a === -1 || (b !== -1 && b < a) ? b + 4 : a + 3;
      }
    } else if (c === '!' || c === '?' || (c === '/' && s[lt + 2] !== undefined && !ALPHA.test(s[lt + 2]))) {
      // A bogus comment (<!x>, <![CDATA[…]]>, <?x>, </ x>) or </>: to the first '>'.
      end = s.indexOf('>', lt + 2) + 1;
      if (end === 0) return { toks: out, open: lt };
    } else if (ALPHA.test(c) || (c === '/' && ALPHA.test(s[lt + 2] ?? ''))) {
      const close = c === '/';
      const from = lt + (close ? 2 : 1);
      const gt = tagEnd(s, from);
      if (gt === -1) return { toks: out, open: lt };
      let k = from;
      while (k < gt && !WS(s[k]) && s[k] !== '/') k++;
      tag = { name: s.slice(from, k).toLowerCase(), close, attrs: s.slice(k, gt) };
      end = gt + 1;
      foreignStep(foreign, s.slice(lt, end));
    } else {
      i = lt + 1; // '1 < 2': a '<' that opens nothing is text
      continue;
    }
    out.push({ at: lt, end, tag, text });
    i = end;
  }
  return { toks: out, open: -1 };
}

// A cell's HTML is read by the Markdown inline parser for its tags and entities, but its words are
// HTML text, not Markdown: each character that would start Markdown markup is backslash-escaped,
// so *a*, `c` and [d](e) in a cell stay those words. Bare addresses (which linkify reads as
// written) are left as they are, and so is an underscore inside a word. A '<' in text opens nothing
// (htmlTokens); one that ends the text is escaped too, so that a tag dropped after it (kept) never
// joins it to the next text as a tag.
const MARKUP = /((?:https?:\/\/|www\.)[^\s<]*)|[\\`*_[\]~!]|<$/gi;
const wordChar = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
const escaper = (keep, at, s, m) => (keep !== undefined ? keep : m === '_' && wordChar(s[at - 1]) && wordChar(s[at + 1]) ? m : `\\${m}`);
const literal = (text) => text.replace(MARKUP, (m, keep, at, s) => escaper(keep, at, s, m));
const literalAsBefore = (html) => html.replace(LITERAL, (m, keep, at, s) => escaper(keep, at, s, m));
// A tag in a cell is kept only where markdown-it reads it as that one tag (its html_inline open or
// close tag, markdown-it 15), with no space but HTML's in it: else it would show as text, or a link
// (<https://e.x> is an autolink to markdown-it and a tag to a browser), or as a tag a browser does
// not see (<img\u00a0alt="a">). Dropped, it shows nothing, as in a browser. Comments show nothing.
const MD_TAG = new RegExp(
  '^(?:<[A-Za-z][A-Za-z0-9\\-]*(?:\\s+[a-zA-Z_:][a-zA-Z0-9:._-]*(?:\\s*=\\s*(?:[^"\'=<>`\\x00-\\x20]+|\'[^\']*\'|"[^"]*"))?)*\\s*\\/?>|<\\/[A-Za-z][A-Za-z0-9\\-]*\\s*>)',
);
const NOT_HTML_SPACE = /(?![\t\n\f\r ])\s/;
function kept(raw) {
  const m = MD_TAG.exec(raw);
  return m !== null && m[0].length === raw.length && !NOT_HTML_SPACE.test(raw) ? raw : '';
}

/**
 * Set on an HTML block token that comes after one leaving a tag, quoted value or bogus comment
 * open (htmlTokens): a browser may read the block from inside that tag, so a table there is read
 * as main read it, its words neither more nor fewer. A comment or raw text left open is the
 * cross-block pass's (raw-text-blocks.js): it drops or cuts the blocks a browser hides.
 */
export const AFTER_OPEN = Symbol('afterOpen');
/** Mark each html_block of `tokens` (in source order) AFTER_OPEN past one left open; `open` says an earlier part left one. Returns whether one is open at the end. */
export function markAfterOpen(tokens, open = false) {
  for (const tok of tokens) {
    if (tok.type !== 'html_block') continue;
    if (open) tok[AFTER_OPEN] = true;
    else {
      const html = str(tok.content);
      const at = htmlTokens(html).open;
      open = at !== -1 && !html.startsWith('<!--', at);
    }
  }
  return open;
}

// A cell's words with the space at its two edges dropped, as a browser shows them.
function trimmed(nodes) {
  const out = [...nodes];
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return merge(out);
}

/**
 * The rows of one HTML <table> as { rows: [{ section, group, cells: [{ th, md, attrs }] }], seen },
 * `seen` its source up to any markup left open, or { why }
 * when it holds what a table block cannot ('nested_table', 'list', 'block', 'text_outside_cells'),
 * or null when the HTML is not one table, as a browser's tokenizer reads it (htmlTokens); where
 * markup is left open, the table ends there. A cell's `md` is its HTML as Markdown the inline
 * parser reads as a browser shows it: text escaped (literal), tags kept or dropped (kept),
 * comments dropped. `asBefore`: read as main read it (TAG, literalAsBefore). Empty <tr> rows are
 * kept here so a row fully covered by a rowspan above survives into grid resolution.
 */
function rowsOf(html, asBefore) {
  const src = str(html).trim();
  if (!/^<table(?=[\s>])/i.test(src) || !/<\/table\s*>$/i.test(src)) return null;
  const { toks, open } = asBefore ? tagsAsBefore(src) : htmlTokens(src);
  if (!asBefore && (toks[0]?.at !== 0 || toks[0].tag?.name !== 'table' || (open === -1 && toks.at(-1).end !== src.length))) return null;
  const rows = [];
  let section = 'body';
  let group = 0;
  let row = null;
  let cell = null;
  let opened = false;
  let closed = false;
  let last = 0;
  // Markup left open ends the table there: a browser shows the cells before it, as if it closed.
  const ends = open === -1 ? [] : [{ at: open, end: src.length, tag: { name: 'table', close: true }, text: null }];
  for (const { at, end, tag, text } of [...toks, ...ends]) {
    const between = text ? src.slice(last, at) + src.slice(text[0], text[1]) : src.slice(last, at);
    last = end;
    if (closed) return null; // more after the table's end: not one table
    if (cell) cell.md += asBefore ? between : literal(between);
    else if (between.trim()) return { why: 'text_outside_cells' };
    if (!tag) {
      if (asBefore && cell) cell.md += src.slice(at, end); // a comment, as main kept it
      continue; // a comment shows nothing; CDATA's text is read
    }
    const { close, name } = tag;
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
        cell.md += asBefore ? src.slice(at, end) : kept(src.slice(at, end));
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
      cell = { th: name === 'th', md: '', attrs: attrsOf(tag.attrs) };
      row.cells.push(cell);
    } else if (name !== 'col' && name !== 'colgroup') {
      return { why: LIST.test(name) ? 'list' : BLOCK.test(name) ? 'block' : 'text_outside_cells' };
    }
  }
  if (!closed) return null;
  if (asBefore) for (const r of rows) for (const c of r.cells) c.md = literalAsBefore(c.md);
  return rows.some((r) => r.cells.length) ? { rows, seen: open === -1 ? src : src.slice(0, open) } : null;
}

/** The table's comments and tags as main read them (TAG), in htmlTokens' shape. */
function tagsAsBefore(src) {
  const toks = [];
  for (const m of src.matchAll(TAG)) {
    const tag = m[2] === undefined ? null : { name: m[2].toLowerCase(), close: m[1] === '/', attrs: m[3] };
    toks.push({ at: m.index, end: m.index + m[0].length, tag, text: null });
  }
  return { toks, open: -1 };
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
 * show its alt (inline-html.js IMG_ALT), where no cell opens a <template>, <select>…; else it
 * reads as before. `asBefore`: the block is
 * AFTER_OPEN, and its table is read as main read it.
 */
export function htmlTable(html, level, past = undefined, imgAlt = false, asBefore = false) {
  const read = rowsOf(html, asBefore);
  if (!read || read.why) return read;
  // A cell's <img> shows its alt unless the table opens a <template>, <select>… before markup left
  // open: past that, a browser reads no element.
  const alts = imgAlt && !opensUnlikeBody(read.seen);
  // thead first and tfoot last, as a browser shows them; source order within each.
  const ordered = read.rows.map((r, i) => ({ r, i })).sort((a, b) => RANK[a.r.section] - RANK[b.r.section] || a.i - b.i).map((x) => x.r);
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
    const content = cell ? trimmed(inline(tree(parser.parseInline(cell.md, alts ? {} : { [NO_IMG_ALT]: true })), at + (align ? 1 : 0), past)) : [];
    return align ? { content, align } : content;
  };
  const row = (r, at) => Array.from({ length: width }, (_, j) => cellOf(r[j] ?? null, j, at));
  const rows = (hasHead ? grid.slice(1) : grid).map((r) => row(r, level + 3));
  const { spans, spread } = spansOf(merged, grid, width, hasHead ? 1 : 0, groupEnd, groupSrcEnd);
  const table = hasHead ? { type: 'table', head: row(grid[0], level + 2), rows } : { type: 'table', rows };
  return { table: spans.length ? { ...table, spans } : table, spread };
}
