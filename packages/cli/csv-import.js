// SPDX-License-Identifier: Apache-2.0
// `import data.csv` (or .tsv): a spreadsheet's rows as a doc with one table block, its first row the
// head; and the way back, a table or sheet block as CSV rows for `get --format csv`.

import path from 'node:path';
import { NUMBER, csvDoc } from './csv-read.js';
import { csvField } from './csv.js';
import { withIds } from './import-ids.js';

export { MAX_CELLS, MAX_ROWS, isCsv, parseCsv } from './csv-read.js';

/**
 * A CSV or TSV file's `text` as { doc, notices }, as csvDoc reads it: `file`'s name (without its
 * extension) the title, a .tsv file split at tabs. With `ids`, withIds.
 */
export function readCsv(text, file, ids = false) {
  const { doc, notices } = csvDoc(text, path.basename(file, path.extname(file)), /\.tsv$/i.test(file));
  return ids ? withIds(doc, notices) : { doc, notices };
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
