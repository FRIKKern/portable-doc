// SPDX-License-Identifier: Apache-2.0
// Table edits of `portable-doc lsp` on the cell under the cursor, of kind refactor.rewrite.table: Add row
// below, Add column right, Delete this row, Delete this column and Sort by this column (ascending, then
// descending once it is sorted). The shape changes are apply_ops' table ops (packages/mcp/ops/table.js):
// their new row or column is moved into place, cell marks and the head row are kept, and cols stays in
// step with the columns. A num or delta column sorts by number, the rest by text; the head row stays on
// top. The table is laid out as format writes it; an action is offered only when the doc it gives
// validates. A table with spans, one the ops cannot read, a doc over MAX_DOC_BYTES, or one a rewrite
// would change a value of, gets none.

import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

const KIND = 'refactor.rewrite.table';
// The ops are loaded here, not imported: a copy of the cli without packages/mcp beside it (the command
// folder tests copy cli/ alone) still loads `lsp`, and offers no table edits.
const ops = await import('../mcp/ops/table.js').catch((e) => {
  if (e?.code === 'ERR_MODULE_NOT_FOUND') return null;
  throw e;
});
const project = (table) => ops.project(table);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const cellsOf = (row) => (Array.isArray(row) ? row : row.cells);
const withCells = (row, cells) => (Array.isArray(row) ? cells : { ...row, cells });
// The ops address a table by id; one without gets a stand-in for the op, taken off again after.
const STAND_IN = 'portable-doc-lsp-table';
// `list` with its last item moved to index `to`.
const lastTo = (list, to) => list.slice(0, -1).toSpliced(to, 0, list.at(-1));
// A cell's words, its marks' words included.
const words = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (isMap(n) ? (typeof n.value === 'string' ? n.value : words(n.children)) : '')).join('') : '');
const cellText = (cell) => words(Array.isArray(cell) ? cell : cell?.content).trim();
const numberOf = (s) => (/^[+-]?(\d[\d,]*)?(\.\d+)?$/.test(s) && /\d/.test(s) ? Number(s.replace(/,/g, '')) : NaN);

/** One op on `table`, as apply_ops runs it: the table it gives, or null. */
const op = (table, action) => ops.applyAction(table, project(table).shape, action);

/** The edits for a cursor in body row `r` (-1: the head row) at column `c`: [{ title, table }]. */
function tableEdits(table, r, c) {
  const out = [];
  const cols = Array.isArray(table.cols) ? table.cols : null;
  const keepCols = (t, fun) => (cols ? { ...t, cols: fun(cols) } : t);
  const added = op(table, 'add-row');
  if (added) out.push({ title: 'Add row below', table: { ...added, rows: lastTo(added.rows, r + 1) } });
  const widened = op(table, 'add-column');
  if (widened) {
    const move = (row) => withCells(row, lastTo(cellsOf(row), c + 1));
    const moved = { ...widened, rows: widened.rows.map(move), ...(Array.isArray(project(table).head) ? { head: move(widened.head) } : {}) };
    out.push({ title: 'Add column right', table: keepCols(moved, (list) => (c < list.length ? list.toSpliced(c + 1, 0, {}) : list)) });
  }
  if (r >= 0 && table.rows.length > 1) {
    const fewer = op(table, `remove-row:${r}`);
    if (fewer) out.push({ title: 'Delete this row', table: fewer });
  }
  const narrower = op(table, `remove-column:${c}`);
  if (narrower) out.push({ title: 'Delete this column', table: keepCols(narrower, (list) => list.toSpliced(c, 1)) });
  const type = isMap(cols?.[c]) ? cols[c].type : undefined;
  const numeric = type === 'num' || type === 'delta';
  const keyed = table.rows.map((row) => ({ row, key: cellText(cellsOf(row)[c]) }));
  const compare = (a, b) => {
    if (numeric) {
      const [x, y] = [numberOf(a.key), numberOf(b.key)];
      if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) - Number.isNaN(y);
      return x - y;
    }
    return a.key.localeCompare(b.key, 'en', { numeric: true });
  };
  const up = keyed.toSorted(compare).map((k) => k.row);
  const same = (list) => list.every((row, i) => row === table.rows[i]);
  if (!same(up)) out.push({ title: 'Sort by this column', table: { ...table, rows: up } });
  else {
    const down = keyed.toSorted((a, b) => compare(b, a)).map((k) => k.row);
    if (!same(down)) out.push({ title: 'Sort by this column (descending)', table: { ...table, rows: down } });
  }
  return out;
}

/** The table cell holding `offset`: { pointer, start, end, table, r, c } (r -1 for the head row), or null. */
function cellAt(doc, body, shift, offset) {
  const offsets = pointerOffsets(body);
  let found = null;
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, blockPath) => {
    if (b.type !== 'table') return;
    const pointer = docPointer(doc, blockPath);
    const start = offsets.get(pointer);
    if (start === undefined || start + shift > offset || valueEnd(body, start) + shift < offset) return;
    const inCell = (cellPointer) => {
      const at = offsets.get(cellPointer);
      return at !== undefined && at + shift <= offset && offset <= valueEnd(body, at) + shift;
    };
    const rowPointer = (row, r) => (Array.isArray(row) ? `${pointer}/rows/${r}` : `${pointer}/rows/${r}/cells`);
    const lists = [...(Array.isArray(b.head) && b.head.length ? [[-1, `${pointer}/head`, b.head]] : []), ...(Array.isArray(b.rows) ? b.rows.map((row, r) => [r, rowPointer(row, r), isMap(row) ? row.cells : row]) : [])];
    for (const [r, at, cells] of lists) {
      if (!Array.isArray(cells) || !inCell(at)) continue;
      const c = cells.findIndex((_, i) => inCell(`${at}/${i}`));
      if (c >= 0) found = { pointer, start: start + shift, end: valueEnd(body, start) + shift, table: b, r, c };
    }
  });
  return found;
}

/** The table edits for `params` (an LSP codeAction request's) over `text`; [] when params.context.only leaves them out. */
export function tableActions(text, params) {
  const only = params.context?.only;
  if (!ops || (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`)))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const found = cellAt(doc, body, shift, offsetAt(text, starts, params.range?.start));
  if (!found || Object.hasOwn(found.table, 'spans')) return [];
  const own = Object.hasOwn(found.table, 'id');
  const table = own ? found.table : { ...found.table, id: STAND_IN };
  if (!project(table)) return [];
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, found.start).line]))[0];
  const range = { start: positionAt(starts, found.start), end: positionAt(starts, found.end) };
  const uri = params.textDocument.uri;
  const steps = found.pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  return tableEdits(table, found.r, found.c).flatMap(({ title, table: next }) => {
    const { id, ...rest } = next;
    const result = own ? next : rest;
    const copy = JSON.parse(body);
    steps.slice(0, -1).reduce((node, step) => node[step], copy)[steps.at(-1)] = result;
    if (!project(next) || !validate(copy).ok) return [];
    const newText = jsonSafe(JSON.stringify(result, null, 2)).replace(/\n/g, `\n${indent}`);
    return [{ title, kind: KIND, edit: { changes: { [uri]: [{ range, newText }] } } }];
  });
}
