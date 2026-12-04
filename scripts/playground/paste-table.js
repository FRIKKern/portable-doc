// A range copied from a spreadsheet as one table block: the clipboard's HTML when Excel, Numbers or
// Google Sheets wrote it (one <table>), else plain text of two or more lines with the same number of
// tab-separated cells. Cells keep the text the sheet showed; bold and italic stay, other styling goes;
// merged cells become spans. The range is rebuilt as a plain <table> and read by the HTML import
// (readHtml: its sanitiser, on a work meter charged per cell), capped at MAX_PASTE_CELLS.
import { readHtml } from '@portable-doc/text';
import { CELL_WORK, meterFor } from '../../packages/text/import-work.js';
import { afterCaret, inString, looksLikeJson, marksByStyle, openDoc } from './paste-html.js';
import { tidyJson } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** The most cells one paste makes a table of; the rows past it are left out, with a notice. */
export const MAX_PASTE_CELLS = 10_000;
const MAX_SPAN = 100;
const SHEET = /google-sheets-html-origin|data-sheets-|urn:schemas-microsoft-com:office:excel|ProgId\s+content=["']?Excel\.Sheet|content=["']?Microsoft Excel|Cocoa HTML Writer/i;
const CELL_TAG = /<(\/?)(table|tr|td|th)\b([^>]*)>/gi;
const ATTR = /\b(style|class|colspan|rowspan|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const KEEP = new Set(['a', 'b', 'strong', 'i', 'em', 's', 'del', 'strike', 'span', 'br', 'code', 'sub', 'sup']);
const NUMBER = /^[(+\-\u2212]*[$\u20ac\u00a3\u00a5]?\d[\d.,']*%?[$\u20ac\u00a3\u00a5]?\)?$/;

const attrsOf = (raw) => Object.fromEntries([...String(raw).matchAll(ATTR)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4]]));
const quoted = (v) => `"${String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
const escaped = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const spanOf = (v) => Math.min(MAX_SPAN, Math.max(1, Number.parseInt(v ?? '1', 10) || 1));
// A cell's words as the sheet showed them, for the head-row guess only.
const shown = (html) => html.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').trim();
const numeric = (html) => NUMBER.test(shown(html).replace(/\s/g, ''));

// A cell's own HTML with only the tags a table cell keeps (marks, links, breaks), each with only its style or href; other tags keep their words, a script or style none.
const cleaned = (html) =>
  html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/gi, (_, slash, raw, attrs) => {
    const name = raw.toLowerCase();
    if (!KEEP.has(name)) return '';
    const a = attrsOf(attrs);
    const kept = slash ? '' : name === 'a' ? (a.href ? ` href=${quoted(a.href)}` : '') : a.style ? ` style=${quoted(a.style)}` : '';
    return `<${slash}${name}${kept}>`;
  });

// The one <table> of a sheet's HTML as rows of { html, colspan, rowspan }, each cell's class and own style read as a <span> around its words; null when it is no sheet's or holds more than one table.
function sheetRows(html) {
  if (!SHEET.test(html) || (html.match(/<table\b/gi) ?? []).length !== 1) return null;
  const classes = new Map([...html.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)].map((m) => [m[1], m[2].replace(/\s+/g, ' ')]));
  const rows = [];
  let cell = null;
  let last = 0;
  const end = (at) => {
    if (cell) cell.html = `<span style=${quoted(cell.style)}>${cleaned(html.slice(cell.from, at))}</span>`;
    cell = null;
  };
  for (const m of html.matchAll(CELL_TAG)) {
    const name = m[2].toLowerCase();
    end(m.index);
    last = m.index + m[0].length;
    if (m[1]) continue;
    if (name === 'tr') rows.push([]);
    if (name !== 'td' && name !== 'th') continue;
    if (!rows.length) rows.push([]);
    const a = attrsOf(m[3]);
    const style = [...String(a.class ?? '').split(/\s+/).map((c) => classes.get(c) ?? ''), a.style ?? ''].join(';');
    cell = { from: last, style, colspan: a.colspan, rowspan: a.rowspan };
    rows.at(-1).push(cell);
  }
  return rows.filter((r) => r.length);
}

// Plain text as tab-separated rows, a "quoted" cell holding tabs, line ends and "" as Excel and Sheets write them; null unless 2+ lines of the same 2+ cells.
function plainRows(plain) {
  const s = String(plain ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
  // Every line starting with a tab is indented code or JSON, not a range.
  if (!s.includes('\t') || !s.includes('\n') || !/(?:^|\n)[^\t]/.test(s)) return null;
  const rows = [[]];
  const CELL = /("(?:[^"]|"")*"|[^\t\n]*)(\t|\n|$)/y;
  for (let m; (m = CELL.exec(s)); ) {
    const raw = /^"[\s\S]*"$/.test(m[1]) ? m[1].slice(1, -1).replace(/""/g, '"') : m[1];
    rows.at(-1).push({ html: escaped(raw).replace(/\n/g, '<br>') });
    if (m[2] === '\n') rows.push([]);
    else if (m[2] === '') break;
  }
  return rows[1] && rows[0][1] && rows.every((r) => r.length === rows[0].length) ? rows : null;
}

/**
 * The clipboard as a spreadsheet range: null when it is none; { single: true } for one cell (it
 * pastes as text); else { table, rows, cols, head, total } with `table` a table block (no id), the
 * first row its head when every cell in it is words and some cell below is a number, and `total`
 * the rows the range had when more than MAX_PASTE_CELLS cells were cut to whole rows within it.
 */
export function sheetTable(html, plain) {
  const source = (typeof html === 'string' && sheetRows(html)) || plainRows(plain);
  if (!source?.length) return null;
  // The grid: each row's cells by column, '' where a merged cell covers one.
  const grid = [];
  const spans = [];
  const pending = [];
  let width = 0;
  for (const [i, r] of source.entries()) {
    const out = [];
    let c = 0;
    const fill = () => {
      for (; pending[c] > 0; c++) {
        pending[c]--;
        out.push('');
      }
    };
    for (const cell of r) {
      fill();
      const [cols, down] = [spanOf(cell.colspan), spanOf(cell.rowspan)];
      if (cols > 1 || down > 1) spans.push({ row: i, col: c, colspan: cols, rowspan: down });
      for (let k = 0; k < cols; k++, c++) {
        out.push(k ? '' : cell.html);
        if (down > 1) pending[c] = down - 1;
      }
    }
    for (; c < pending.length; c++) {
      if (pending[c] > 0) pending[c]--;
      out.push('');
    }
    const wide = Math.min(MAX_PASTE_CELLS, Math.max(width, out.length));
    if (grid.length && (grid.length + 1) * wide > MAX_PASTE_CELLS) break;
    width = wide;
    grid.push(out);
  }
  if (width < 2 && !grid[1]) return { single: true };
  const rows = grid.map((r) => Array.from({ length: width }, (_, j) => r[j] ?? ''));
  const head = rows[0].some((h) => shown(h)) && !rows[0].some(numeric) && rows.slice(1).some((r) => r.some(numeric));
  const cell = (tag) => (h) => `<${tag}>${h}</${tag}>`;
  const page = `<table>${rows.map((r, i) => `<tr>${r.map(cell(head && i === 0 ? 'th' : 'td')).join('')}</tr>`).join('')}</table>`;
  const meter = meterFor();
  meter.spend(rows.length * width * CELL_WORK);
  const [table] = readHtml(marksByStyle(page), { wholePage: true, limits: meter }).blocks;
  if (table?.type !== 'table') return null;
  // Spans in body rows only, as the table block keeps them, clipped to the rows kept.
  const top = head ? 1 : 0;
  const kept = spans
    .filter((s) => s.row >= top && rows[s.row] && s.col < width)
    .map((s) => ({ row: s.row - top, col: s.col, colspan: Math.min(s.colspan, width - s.col), rowspan: Math.min(s.rowspan, rows.length - s.row) }))
    .filter((s) => s.colspan > 1 || s.rowspan > 1);
  const out = { type: 'table', ...(table.head ? { head: table.head } : {}), rows: table.rows, ...(kept.length ? { spans: kept } : {}) };
  return { table: out, rows: rows.length, cols: width, head, ...(source[rows.length] ? { total: source.length } : {}) };
}

const many = (n, word) => `${n.toLocaleString('en-US')} ${n === 1 ? word : `${word}s`}`;

/**
 * What pasting a spreadsheet range does to the editor's text `current`, the caret at `caret` (null:
 * at the end): null when the clipboard is no range (pastedHtml decides), { plain: true } for one
 * cell or a caret inside a JSON string (it pastes as text), { error } over `limit`, else { text, at,
 * status } with the table after the top block the caret is in, or as a new doc in an empty editor.
 */
export function pastedTable(html, plain, current, caret = null, limit = MAX_DOC_BYTES) {
  if (looksLikeJson(plain)) return null;
  const range = sheetTable(html, plain);
  if (!range) return null;
  if (range.single) return { plain: true };
  const empty = String(current ?? '').trim() === '';
  const open = empty ? null : openDoc(current);
  if (!empty && (!open || inString(current, caret))) return open ? { plain: true } : null;
  let id = 1;
  while (open?.taken.has(`pasted-${id}`)) id += 1;
  const block = { type: 'table', id: `pasted-${id}`, ...range.table };
  const { text, at } = empty ? { text: tidyJson(JSON.stringify({ blocks: [block] }), limit), at: '/blocks/0' } : afterCaret(current, caret, open, [block]);
  if (overCap(text, limit)) return { error: `the pasted table makes the doc too big for the editor (over ${limit / 1_000_000} MB)` };
  const cut = range.total ? ` The range had ${many(range.total, 'row')}; the first ${many(range.rows, 'row')} are pasted (${MAX_PASTE_CELLS.toLocaleString('en-US')} cells at most).` : '';
  const head = range.head ? ', the first row as its head' : '';
  return { text, at, status: `Pasted a table of ${many(range.rows, 'row')} and ${many(range.cols, 'column')} at ${at}${head}.${cut} Shift+paste pastes plain text.` };
}
