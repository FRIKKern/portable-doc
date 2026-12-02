// SPDX-License-Identifier: Apache-2.0
// `portable-doc import data.csv` (or .tsv): a spreadsheet's rows as a doc with one table, and
// `get --format csv`: a table or sheet block written back out as CSV through csv.js.

import path from 'node:path';
import { csvField } from './csv.js';
import { withIds } from './import-ids.js';

/** The most rows (head included) and cells an import reads; past either it stops, with one notice. */
export const CSV_LIMITS = Object.freeze({ rows: 10_000, cells: 100_000 });

export const isCsv = (file) => typeof file === 'string' && /\.(?:csv|tsv)$/i.test(file);

// A plain decimal number as a spreadsheet writes one: what types a column num, and what get writes bare.
const NUMBER = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * `text` read as RFC 4180 with `sep` between fields: quoted fields, "" for a quote, line breaks inside
 * quotes, a leading BOM, and CRLF, LF or CR ending a row. A blank line is no row. Stops before the row
 * that would pass CSV_LIMITS: { rows: [{ fields, line }], cut } with cut the line it stopped at.
 */
export function parseCsv(text, sep = ',') {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let fields = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  let cells = 0;
  let cut = null;
  const endRow = () => {
    fields.push(field);
    field = '';
    if (!(fields.length === 1 && fields[0] === '')) {
      if (rows.length + 1 > CSV_LIMITS.rows || cells + fields.length > CSV_LIMITS.cells) cut = start;
      else {
        rows.push({ fields, line: start });
        cells += fields.length;
      }
    }
    fields = [];
  };
  for (let i = 0; i < s.length && cut === null; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') (field += '"'), i++;
      else if (ch === '"') quoted = false;
      else {
        if (ch === '\n' || (ch === '\r' && s[i + 1] !== '\n')) line++;
        field += ch;
      }
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) fields.push(field), (field = '');
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      endRow();
      start = ++line;
    } else field += ch;
  }
  if (cut === null && (field !== '' || fields.length)) endRow();
  return { rows, cut };
}

const cell = (value) => (value === '' ? [] : [{ type: 'text', value }]);

/**
 * A CSV (or, for a .tsv `file`, tab separated) text as { doc, notices }: the file name as title and one
 * table, its first row the head. A column whose every filled cell is a number is typed num, its cells'
 * text kept as written. Short rows are padded, with one notice; past CSV_LIMITS the rest is left out,
 * with one notice. With `ids`, withIds.
 */
export function readCsv(text, file, ids = false) {
  const { rows, cut } = parseCsv(text, /\.tsv$/i.test(file ?? '') ? '\t' : ',');
  const notices = [];
  const width = Math.max(0, ...rows.map((r) => r.fields.length));
  const short = rows.filter((r) => r.fields.length < width);
  if (short.length) notices.push({ code: 'csv_rows_padded', path: '/blocks/0', line: short[0].line, rows: short.length, fix: `give every row ${width} fields` });
  if (cut !== null) notices.push({ code: 'csv_rows_left_out', path: '/blocks/0', line: cut, fix: `split the file: an import reads at most ${CSV_LIMITS.rows} rows and ${CSV_LIMITS.cells} cells` });
  const grid = rows.map((r) => [...r.fields, ...Array(width - r.fields.length).fill('')]);
  const [head = [], ...body] = grid;
  const num = Array.from({ length: width }, (_, j) => body.some((r) => r[j] !== '') && body.every((r) => r[j] === '' || NUMBER.test(r[j])));
  const table = { type: 'table', ...(num.some(Boolean) ? { cols: num.map((n) => (n ? { type: 'num' } : {})) } : {}), head: head.map(cell), rows: body.map((r) => r.map(cell)) };
  const title = file && file !== '-' ? path.basename(file, path.extname(file)) : undefined;
  const doc = { ...(title ? { title } : {}), blocks: rows.length ? [table] : [] };
  return ids ? withIds(doc, notices) : { doc, notices };
}

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A table cell's words: a string or number as written, a list of inline nodes or a cell's text or content joined. */
const words = (c) =>
  typeof c === 'string' ? c
  : typeof c === 'number' ? String(c)
  : Array.isArray(c) ? c.map(words).join('')
  : !isMap(c) ? ''
  : c.type === 'break' || c.type === 'hardBreak' ? '\n'
  : typeof c.value === 'string' ? c.value
  : typeof c.text === 'string' ? c.text
  : words(c.content);

const rowOf = (r) => (isMap(r) && Array.isArray(r.cells) ? r.cells : Array.isArray(r) ? r : []);

// A number's text is written bare, as csv.js writes a number; any other text through csvField, so a formula lead is guarded.
const field = (v) => (typeof v === 'number' || NUMBER.test(v) ? String(v) : csvField(v));
const line = (fields) => `${fields.map(field).join(',')}\r\n`;

/** A table or sheet block as CSV text, its head first; null for any other block. */
export function blockCsv(b) {
  if (!isMap(b)) return null;
  if (b.type === 'sheet') {
    const snap = isMap(b.snapshot) ? b.snapshot : {};
    const value = (v) => (typeof v === 'number' ? v : words(v));
    const head = Array.isArray(snap.head) ? [snap.head.map(value)] : [];
    return [...head, ...(Array.isArray(snap.rows) ? snap.rows : []).map((r) => (Array.isArray(r) ? r : []).map(value))].map(line).join('');
  }
  if (b.type !== 'table') return null;
  let head = Array.isArray(b.head) ? b.head : [];
  let rows = Array.isArray(b.rows) ? b.rows : [];
  const columns = Array.isArray(b.columns) && b.columns.length && b.columns.every(isMap) ? b.columns : null;
  if (!head.length && columns) {
    head = columns.map((c) => (c.text ?? c.key ?? ''));
    if (columns.every((c) => typeof c.key === 'string' && c.key !== '')) rows = rows.map((r) => (isMap(r) && !Array.isArray(r.cells) ? columns.map((c) => r[c.key] ?? '') : r));
  }
  return [...(head.length ? [head] : []), ...rows.map(rowOf)].map((r) => line(r.map(words))).join('');
}
