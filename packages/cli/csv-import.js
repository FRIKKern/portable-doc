// SPDX-License-Identifier: Apache-2.0
// `import data.csv` (or .tsv): a spreadsheet's rows as a doc with one table block, its first row the
// head; and the way back, a table or sheet block as CSV rows for `get --format csv`. No node: import,
// so the playground bundles readCsv too; `import --ids` adds the ids in commands/import.js.

import { csvField } from './csv.js';

export const isCsv = (file) => typeof file === 'string' && /\.(?:csv|tsv)$/i.test(file);

/** The most rows (the head counted) and cells one import keeps; past either it stops with a notice. */
export const MAX_ROWS = 10_000;
export const MAX_CELLS = 100_000;

// A plain number as a spreadsheet writes one: 12, -3.5, .5, 1e6. Such text is a number, not a formula.
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * RFC 4180 `text` as { records: [{ line, fields }], cut }, split at `sep`: a field in double quotes may
 * hold the separator, a line break and "" for one quote; a record ends at CRLF, LF or CR; a leading BOM
 * and blank lines are skipped. Past MAX_ROWS records or MAX_CELLS fields it stops; `cut` is the line it stopped at.
 */
export function parseCsv(text, sep = ',') {
  const s = text.replace(/^\uFEFF/, '');
  const records = [];
  let fields = [];
  let field = '';
  let quoted = false; // inside a quoted field now
  let wasQuoted = false; // this field opened with a quote
  let line = 1;
  let start = 1;
  let cells = 0;
  // End the record: false when it is past a limit, so the parse stops there.
  const end = () => {
    fields.push(field);
    const blank = fields.length === 1 && fields[0] === '' && !wasQuoted;
    if (!blank) {
      if (records.length + 1 > MAX_ROWS || cells + fields.length > MAX_CELLS) return false;
      cells += fields.length;
      records.push({ line: start, fields });
    }
    fields = [];
    field = '';
    wasQuoted = false;
    return true;
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const lineEnd = ch === '\n' || ch === '\r';
    // CRLF is one line end.
    if (ch === '\r' && s[i + 1] === '\n') i++;
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') (field += '"'), i++;
      else if (ch === '"') quoted = false;
      else field += lineEnd ? '\n' : ch;
      if (lineEnd) line++;
    } else if (ch === '"' && field === '' && !wasQuoted) quoted = wasQuoted = true;
    else if (ch === sep) (fields.push(field), (field = ''), (wasQuoted = false));
    else if (lineEnd) {
      if (!end()) return { records, cut: start };
      start = ++line;
    } else field += ch;
  }
  if ((field !== '' || fields.length || wasQuoted) && !end()) return { records, cut: start };
  return { records };
}

const cell = (value) => (value === '' ? [] : [{ type: 'text', value }]);

/**
 * A CSV or TSV file's `text` as { doc, notices }: `file`'s name (without its extension) the title, one
 * table block whose head is the first row and rows the rest, as written. A column whose every non-empty
 * cell is a plain number is typed num in `cols`. Short rows are padded with empty cells (one notice);
 * rows past MAX_ROWS or MAX_CELLS are left out (one notice).
 */
export function readCsv(text, file) {
  const { records, cut } = parseCsv(text, /\.tsv$/i.test(file) ? '\t' : ',');
  const notices = [];
  const width = records.reduce((n, r) => Math.max(n, r.fields.length), 0);
  const short = records.filter((r) => r.fields.length < width);
  if (short.length) notices.push({ code: 'csv_rows_padded', path: '/blocks/0', line: short[0].line, rows: short.length, fix: `${short.length} row${short.length === 1 ? '' : 's'} had fewer than ${width} cells; empty cells were added at the end` });
  if (cut !== undefined) notices.push({ code: 'csv_rows_left_out', path: '/blocks/0/rows', line: cut, fix: `this line and the rest were left out: a table takes at most ${MAX_ROWS} rows and ${MAX_CELLS} cells; split the file` });
  const grid = records.map((r) => [...r.fields, ...Array(width - r.fields.length).fill('')]);
  const [head = [], ...rows] = grid;
  const num = Array.from({ length: width }, (_, j) => rows.some((r) => r[j] !== '') && rows.every((r) => r[j] === '' || NUMBER.test(r[j].trim())));
  const table = { type: 'table', head: head.map(cell), rows: rows.map((r) => r.map(cell)), ...(num.some(Boolean) ? { cols: num.map((n) => ({ type: n ? 'num' : 'text' })) } : {}) };
  // The file's name without its folder or extension, as path.basename(file, path.extname(file)) gives it.
  const title = String(file).replace(/^.*[\\/]/, '').replace(/(.)\.[^.]*$/, '$1');
  return { doc: { ...(title ? { title } : {}), blocks: [table] }, notices };
}

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// An inline node's words: its value or text, else its content's.
const nodeText = (n) => (typeof n === 'string' ? n : typeof n === 'number' ? String(n) : !isMap(n) ? '' : typeof n.value === 'string' ? n.value : typeof n.text === 'string' ? n.text : Array.isArray(n.content) ? n.content.map(nodeText).join('') : '');
/** A table cell's words: a string or number as is, a list of inline nodes joined, a cell's text or content. */
export const cellText = (c) => (Array.isArray(c) ? c.map(nodeText).join('') : nodeText(c));

/** True for a block `get --format csv` can print: a table or a sheet. */
export const isTabular = (b) => isMap(b) && (b.type === 'table' || b.type === 'sheet');

/** A table or sheet block's head and rows as lists of strings: [head (maybe empty), ...rows]. */
function tableGrid(b) {
  if (b.type === 'sheet') {
    const snap = isMap(b.snapshot) ? b.snapshot : {};
    const list = (v) => (Array.isArray(v) ? v : []);
    return [list(snap.head).map(cellText), ...list(snap.rows).map((r) => list(r).map(cellText))];
  }
  const columns = Array.isArray(b.columns) ? b.columns : [];
  let head = Array.isArray(b.head) ? b.head : Array.isArray(b.header) ? b.header : [];
  if (!head.length && columns.length && columns.every(isMap)) head = columns.map((c) => c.text ?? c.label ?? c.key ?? '');
  const keys = columns.length && columns.every((c) => isMap(c) && typeof c.key === 'string' && c.key !== '') ? columns.map((c) => c.key) : null;
  const cells = (r) => (Array.isArray(r) ? r : isMap(r) && Array.isArray(r.cells) ? r.cells : keys && isMap(r) ? keys.map((k) => r[k] ?? '') : []);
  return [head.map(cellText), ...(Array.isArray(b.rows) ? b.rows : []).map((r) => cells(r).map(cellText))];
}

/** Table or sheet `b` as CSV: its head (when it has one), then each row, every row as wide as the widest; a plain number written as is, other text guarded as csvField guards it. */
export function tableCsv(b) {
  const [head, ...rows] = tableGrid(b);
  const all = head.length ? [head, ...rows] : rows;
  const width = all.reduce((n, r) => Math.max(n, r.length), 0);
  const field = (t) => (NUMBER.test(t) ? t : csvField(t));
  return all.map((r) => `${Array.from({ length: width }, (_, j) => field(r[j] ?? '')).join(',')}\r\n`).join('');
}
