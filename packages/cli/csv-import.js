// SPDX-License-Identifier: Apache-2.0
// `portable-doc import data.csv` (or .tsv): RFC 4180 rows as a doc with one table, the first row its
// head; and the way back, a table or sheet block as CSV for `get --format csv`.

import path from 'node:path';
import { csvField } from './csv.js';
import { withIds } from './import-ids.js';

/** The most rows and cells an import keeps; past either it stops with one csv_rows_cut notice, as the Markdown import's budget does. */
export const CSV_LIMITS = Object.freeze({ rows: 10_000, cells: 200_000 });

export const isCsv = (file) => typeof file === 'string' && /\.[ct]sv$/i.test(file);

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const isNumber = (text) => NUMBER.test(text.trim());

/**
 * `text` split into records by `sep` as RFC 4180 reads them: a field in quotes may hold the
 * separator, a line break and "" for a quote; a BOM is dropped; CRLF, LF or a lone CR ends a record.
 * Each record is { cells, line }, its first line counted from 1; a blank line is no record.
 * Stops past CSV_LIMITS, giving the line of the first record left out as `cutAt`.
 */
export function parseCsv(text, sep = ',') {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records = [];
  let cells = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  let total = 0;
  let i = 0;
  const end = () => {
    cells.push(field);
    const blank = cells.length === 1 && cells[0] === '' && !quoted;
    if (!blank) records.push({ cells, line: start });
    total += blank ? 0 : cells.length;
    cells = [];
    field = '';
    quoted = false;
  };
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"' && field === '' && !quoted) {
      // A quoted field: to the closing quote, "" a quote, line breaks kept as written.
      quoted = true;
      i++;
      while (i < s.length && !(s[i] === '"' && s[i + 1] !== '"')) {
        if (s[i] === '"') i++;
        else if (s[i] === '\n' || (s[i] === '\r' && s[i + 1] !== '\n')) line++;
        field += s[i++];
      }
      i++;
      continue;
    }
    if (ch === sep) {
      cells.push(field);
      field = '';
      quoted = false;
      i++;
    } else if (ch === '\r' || ch === '\n') {
      end();
      i += ch === '\r' && s[i + 1] === '\n' ? 2 : 1;
      line++;
      start = line;
      if (records.length > CSV_LIMITS.rows + 1 || total > CSV_LIMITS.cells) return { records: records.slice(0, -1), cutAt: records.at(-1).line };
    } else {
      field += ch;
      i++;
    }
  }
  if (field !== '' || cells.length || quoted) end();
  if (records.length > CSV_LIMITS.rows + 1 || total > CSV_LIMITS.cells) return { records: records.slice(0, -1), cutAt: records.at(-1).line };
  return { records };
}

const cell = (text) => (text === '' ? [] : [{ type: 'text', value: text }]);

/**
 * A CSV (or, for a .tsv `file`, tab-separated) text as { doc, notices }: the file's name as title and
 * one table, its first record the head. A column whose every filled cell is a number is typed num and
 * keeps each cell's text as written. Short records are padded, one csv_rows_padded notice for all.
 */
export function readCsv(text, file = 'data.csv', ids = false) {
  const { records, cutAt } = parseCsv(text, /\.tsv$/i.test(file) ? '\t' : ',');
  const title = path.basename(file, path.extname(file));
  const notices = [];
  if (!records.length) return ids ? withIds({ title, blocks: [] }, notices) : { doc: { title, blocks: [] }, notices };
  const width = Math.max(...records.map((r) => r.cells.length));
  const short = records.filter((r) => r.cells.length < width);
  if (short.length) {
    const first = records.indexOf(short[0]);
    notices.push({ code: 'csv_rows_padded', path: first === 0 ? '/blocks/0/head' : `/blocks/0/rows/${first - 1}`, line: short[0].line, fix: `${short.length} of ${records.length} rows had fewer than ${width} cells; each was padded with empty cells` });
  }
  if (cutAt !== undefined) notices.push({ code: 'csv_rows_cut', path: '/blocks/0/rows', line: cutAt, fix: `this row and every one after it were left out (past ${CSV_LIMITS.rows} rows or ${CSV_LIMITS.cells} cells); split the file` });
  const grid = records.map((r) => [...r.cells, ...Array(width - r.cells.length).fill('')]);
  const [head, ...rows] = grid;
  const num = head.map((_, j) => rows.some((r) => r[j].trim() !== '') && rows.every((r) => r[j].trim() === '' || isNumber(r[j])));
  const table = { type: 'table', head: head.map(cell), ...(num.some(Boolean) ? { columns: num.map((n) => ({ type: n ? 'num' : 'text' })) } : {}), rows: rows.map((r) => r.map(cell)) };
  const doc = { title, blocks: [table] };
  return ids ? withIds(doc, notices) : { doc, notices };
}

const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** A cell's text: a string or number as is, else its inline nodes' text joined. */
function cellText(c) {
  if (typeof c === 'string') return c;
  if (typeof c === 'number' || typeof c === 'boolean') return String(c);
  if (Array.isArray(c)) return c.map(cellText).join('');
  if (!isMap(c)) return '';
  if (typeof c.text === 'string') return c.text;
  if (typeof c.value === 'string' || typeof c.value === 'number') return String(c.value);
  return Array.isArray(c.content) ? cellText(c.content) : '';
}

/** A table's (or sheet snapshot's) rows of text, the head first when it has one. */
function tableGrid(b) {
  if (b.type === 'sheet') {
    const snap = isMap(b.snapshot) ? b.snapshot : {};
    const rows = Array.isArray(snap.rows) ? snap.rows.map((r) => (Array.isArray(r) ? r : [])) : [];
    return [...(Array.isArray(snap.head) && snap.head.length ? [snap.head] : []), ...rows].map((r) => r.map((c) => (typeof c === 'number' ? c : cellText(c))));
  }
  const columns = Array.isArray(b.columns) ? b.columns : [];
  const keys = columns.length && columns.every((c) => isMap(c) && typeof c.key === 'string') ? columns.map((c) => c.key) : null;
  let head = Array.isArray(b.head) ? b.head : Array.isArray(b.header) ? b.header : [];
  if (!head.length && columns.length && columns.every(isMap)) head = columns.map((c) => c.text ?? c.key ?? '');
  const row = (r) => (Array.isArray(r) ? r : isMap(r) && Array.isArray(r.cells) ? r.cells : keys && isMap(r) ? keys.map((k) => r[k] ?? '') : []);
  const rows = Array.isArray(b.rows) ? b.rows.map(row) : [];
  return [...(head.length ? [head] : []), ...rows].map((r) => r.map(cellText));
}

/**
 * Table or sheet block `b` as CSV, CRLF line ends: each text cell through csvField, so one that starts
 * with =, +, -, @ or a tab is guarded as other CSV output is; a cell that reads as a number is written bare.
 */
export function tableCsv(b) {
  const field = (c) => (typeof c === 'string' && isNumber(c) ? c : csvField(c));
  return tableGrid(b).map((r) => `${r.map(field).join(',')}\r\n`).join('');
}
