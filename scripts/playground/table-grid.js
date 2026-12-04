// The playground's table grid, its pure part: a table block read as rows of cells and each grid
// edit (a cell's text, a row or column added or removed, the head row, a column's align) done on
// the block's JSON. A cell is an array of inline nodes, a string or number, or { content, align };
// the align a column shows lives on its cells (left drops it), and `cols` and `spans` move with the
// columns and rows they name. Each edit returns a new block; the block given is not changed. Sort,
// transpose and drop empty rows are `portable-doc table`'s own edits (packages/cli/table-core.js).

import * as tableOps from '../../packages/cli/ops/table.js';
import { Refused, editTableWith } from '../../packages/cli/table-core.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const ALIGNS = ['left', 'center', 'right'];
const HEAD = -1; // the row index of the head row

const contentOf = (cell) => (isMap(cell) && Object.hasOwn(cell, 'content') ? cell.content : cell);
const alignOfCell = (cell) => (isMap(cell) && ALIGNS.includes(cell.align) && cell.align !== 'left' ? cell.align : 'left');
const plainNode = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string' && Object.keys(n).every((k) => k === 'type' || k === 'value');

/** A cell's text, and whether it is plain (its text is all it holds, so typing it loses nothing). */
export function cellView(cell) {
  const content = contentOf(cell);
  if (content === undefined || content === null) return { text: '', plain: true };
  if (typeof content === 'string') return { text: content, plain: true };
  if (typeof content === 'number') return { text: String(content), plain: false };
  if (Array.isArray(content)) {
    const text = content.map((n) => (isMap(n) && typeof n.value === 'string' ? n.value : isMap(n) && typeof n.text === 'string' ? n.text : '')).join('');
    return { text, plain: content.every(plainNode) };
  }
  return { text: '', plain: false };
}

/**
 * The grid of a table block: { head, rows, width, aligns } (head null when there is no head row,
 * each cell { text, plain }), or { error } for a table the grid cannot hold (records under columns,
 * the old header name, rows that are not lists of cells).
 */
export function gridOf(block) {
  if (!isMap(block) || block.type !== 'table') return { error: 'not a table' };
  if (block.columns !== undefined || block.header !== undefined) return { error: 'this table names its columns; edit it in the JSON' };
  const rows = block.rows ?? [];
  if (!Array.isArray(rows) || !rows.every(Array.isArray)) return { error: 'its rows are not lists of cells; edit it in the JSON' };
  if (block.head !== undefined && !Array.isArray(block.head)) return { error: 'its head is not a list of cells; edit it in the JSON' };
  const head = Array.isArray(block.head) ? block.head : null;
  const all = head ? [head, ...rows] : rows;
  const width = all.reduce((n, r) => Math.max(n, r.length), 1);
  const aligns = Array.from({ length: width }, (_, c) => all.map((r) => alignOfCell(r[c])).find((a) => a !== 'left') ?? 'left');
  return { head: head ? head.map(cellView) : null, rows: rows.map((r) => r.map(cellView)), width, aligns };
}

const rowsOf = (block) => (Array.isArray(block.rows) ? block.rows : []);
const emptyCell = (align) => (align === 'left' ? [] : { content: [], align });
const emptyRow = (aligns) => aligns.map(emptyCell);

/** `block` with the cell at row `r` (-1 the head) and column `c` holding `text`; the cell's align and a string cell's kind stay. A cell that is not plain is refused: { error }. */
export function setCellText(block, r, c, text) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  const row = r === HEAD ? block.head : rowsOf(block)[r];
  if (!row || c < 0 || c >= grid.width) return { error: 'no such cell' };
  const cell = row[c];
  if (!cellView(cell).plain) return { error: 'this cell holds more than text; edit it in the JSON' };
  const content = typeof contentOf(cell) === 'string' ? text : text === '' ? [] : [{ type: 'text', value: text }];
  const next = Array.from({ length: Math.max(row.length, c + 1) }, (_, i) => (Object.hasOwn(row, i) ? row[i] : emptyCell(grid.aligns[i])));
  next[c] = isMap(cell) && Object.hasOwn(cell, 'content') ? { ...cell, content } : content;
  if (r === HEAD) return { ...block, head: next };
  return { ...block, rows: rowsOf(block).map((x, i) => (i === r ? next : x)) };
}

// spans name body rows and columns; an edit shifts those after it and drops those on what it removes.
function shiftSpans(block, key, from, by) {
  if (!Array.isArray(block.spans)) return block;
  const spans = block.spans.flatMap((s) => {
    if (!isMap(s) || typeof s[key] !== 'number') return [s];
    if (by < 0 && s[key] === from) return [];
    return [s[key] >= from + (by < 0 ? 1 : 0) ? { ...s, [key]: s[key] + by } : s];
  });
  const next = { ...block, spans };
  if (!spans.length) delete next.spans;
  return next;
}

/** `block` with an empty row after body row `r` (-1: first in the body), its cells aligned as their columns. */
export function addRow(block, r) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  const rows = [...rowsOf(block)];
  const at = Math.min(Math.max(r + 1, 0), rows.length);
  rows.splice(at, 0, emptyRow(grid.aligns));
  return shiftSpans({ ...block, rows }, 'row', at, 1);
}

/** `block` without body row `r`. */
export function removeRow(block, r) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  if (!Number.isInteger(r) || !Object.hasOwn(rowsOf(block), r)) return { error: 'no such row' };
  return shiftSpans({ ...block, rows: rowsOf(block).filter((_, i) => i !== r) }, 'row', r, -1);
}

/** `block` with an empty column right of column `c` (-1: first); a cols list gains an entry at its place. */
export function addColumn(block, c) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  const at = Math.min(Math.max(c + 1, 0), grid.width);
  const insert = (row) => {
    const next = Array.from({ length: Math.max(row.length, at) }, (_, i) => (Object.hasOwn(row, i) ? row[i] : []));
    next.splice(at, 0, []);
    return next;
  };
  const next = { ...block, rows: rowsOf(block).map(insert) };
  if (Array.isArray(block.head)) next.head = insert(block.head);
  if (Array.isArray(block.cols) && (at === 0 || Object.hasOwn(block.cols, at - 1))) next.cols = [...block.cols.slice(0, at), {}, ...block.cols.slice(at)];
  return shiftSpans(next, 'col', at, 1);
}

/** `block` without column `c`: its cells (and the align they carry), its cols entry and spans on it. */
export function removeColumn(block, c) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  if (c < 0 || c >= grid.width) return { error: 'no such column' };
  if (grid.width === 1) return { error: 'a table keeps one column' };
  const drop = (row) => row.filter((_, i) => i !== c);
  const next = { ...block, rows: rowsOf(block).map(drop) };
  if (Array.isArray(block.head)) next.head = drop(block.head);
  if (Array.isArray(block.cols)) {
    next.cols = drop(block.cols);
    if (!next.cols.length) delete next.cols;
  }
  return shiftSpans(next, 'col', c, -1);
}

/** `block` with a head row from its first body row, or (with one already) that head put back as the first body row. */
export function toggleHead(block) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  const rows = rowsOf(block);
  if (Array.isArray(block.head)) {
    const next = { ...block, rows: [block.head, ...rows] };
    delete next.head;
    return shiftSpans(next, 'row', 0, 1);
  }
  const { rows: _rows, ...rest } = shiftSpans(block, 'row', 0, -1);
  return { ...rest, head: rows[0] ?? emptyRow(grid.aligns), rows: rows.slice(1) };
}

/** `block` with every cell of column `c` aligned `align` (left: the plain cell, no align). */
export function setAlign(block, c, align) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  if (!ALIGNS.includes(align)) return { error: `align is left, center or right, not ${align}` };
  if (c < 0 || c >= grid.width) return { error: 'no such column' };
  const put = (cell) => {
    if (align === 'left') {
      if (!isMap(cell) || !Object.hasOwn(cell, 'align')) return cell;
      const { align: _align, ...rest } = cell;
      return Object.keys(rest).length === 1 && Object.hasOwn(rest, 'content') ? rest.content : rest;
    }
    return isMap(cell) && Object.hasOwn(cell, 'content') ? { ...cell, align } : { content: cell ?? [], align };
  };
  const along = (row) => Array.from({ length: Math.max(row.length, c + 1) }, (_, i) => (i === c ? put(row[i]) : Object.hasOwn(row, i) ? row[i] : []));
  const next = { ...block, rows: rowsOf(block).map(along) };
  if (Array.isArray(block.head)) next.head = along(block.head);
  return next;
}

// `block` after `portable-doc table`'s `action`, or { error } naming what was refused and why.
function tableEdit(block, doing, action, word, opts = {}) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  try {
    return editTableWith(tableOps, block, action, word, opts).table;
  } catch (error) {
    if (error instanceof Refused) return { error: `${doing} refused: ${error.message}` };
    throw error;
  }
}

/**
 * `block` with its body rows sorted by column `c` as `portable-doc table sort` sorts them, by number
 * (--numeric) when its cols entry is a num column: ascending, or descending when they are in that
 * order already, so a second click turns it round. The head row stays on top.
 */
export function sortByColumn(block, c) {
  const grid = gridOf(block);
  if (grid.error) return grid;
  if (!Number.isInteger(c) || c < 0 || c >= grid.width) return { error: 'no such column' };
  const numeric = Array.isArray(block.cols) && isMap(block.cols[c]) && block.cols[c].type === 'num';
  const up = tableEdit(block, 'sorting', 'sort', String(c + 1), { numeric });
  if (up.error || JSON.stringify(up.rows) !== JSON.stringify(block.rows)) return up;
  return tableEdit(block, 'sorting', 'sort', String(c + 1), { numeric, desc: true });
}

/** `block` with rows and columns swapped as `portable-doc table transpose` swaps them. */
export const transpose = (block) => tableEdit(block, 'transposing', 'transpose');

/** `block` without the body rows that hold no words, as `portable-doc table drop-empty-rows` drops them. */
export function dropEmptyRows(block) {
  const next = tableEdit(block, 'dropping empty rows', 'drop-empty-rows');
  if (!next.error && JSON.stringify(next.rows) === JSON.stringify(rowsOf(block))) return { error: 'no body row is empty' };
  return next;
}
