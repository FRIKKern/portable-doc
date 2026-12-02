// The playground's table grid, its pure part: a table block read as a grid of cells (each one's
// plain text, and whether typing can replace it without losing a mark or a link), and each grid edit
// (a cell's text, a row or column added or removed, the head row, a column's align) as the table's
// next JSON. A column's align is held on its cells as { content, align }, as an imported table holds
// it; cols (each column's type) and spans (merged cells) move with the rows and columns they name.
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const HEAD = -1;
export const ALIGNS = ['left', 'center', 'right'];

const isTextNode = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string' && Object.keys(n).every((k) => k === 'type' || k === 'value');
const rowCells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : null);
const withCells = (row, cells) => (isMap(row) ? { ...row, cells } : cells);
const textOf = (node) => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (!isMap(node)) return node === undefined || node === null ? '' : String(node);
  if (typeof node.value === 'string') return node.value;
  if (typeof node.text === 'string') return node.text;
  return textOf(node.children ?? node.content ?? '');
};

/** A cell as the grid shows it: { text, plain } (plain: only unmarked text, so typing keeps everything). */
export function cellOf(cell) {
  if (cell === undefined || typeof cell === 'string') return { text: cell ?? '', plain: true };
  if (isMap(cell) && typeof cell.text === 'string') return { text: cell.text, plain: true };
  const nodes = Array.isArray(cell) ? cell : isMap(cell) && Array.isArray(cell.content) ? cell.content : null;
  return { text: textOf(nodes ?? cell), plain: nodes !== null && nodes.every(isTextNode) };
}

const alignOf = (cell) => (isMap(cell) && ALIGNS.includes(cell.align) ? cell.align : null);

/**
 * `block` as a grid, or null when it is not a table the grid can edit (a `columns` or `header` field,
 * keyed rows): { head: cells | null, rows: [cells], width, align: per column }. A short row reads as
 * empty cells at its end.
 */
export function gridOf(block) {
  if (!isMap(block) || block.type !== 'table' || 'columns' in block || 'header' in block) return null;
  if (block.head !== undefined && !Array.isArray(block.head)) return null;
  const rows = block.rows === undefined ? [] : Array.isArray(block.rows) ? block.rows.map(rowCells) : null;
  if (!rows || rows.some((r) => r === null)) return null;
  const head = block.head?.length ? block.head : null;
  const width = rows.reduce((n, r) => Math.max(n, r.length), Math.max(1, head?.length ?? 0));
  const align = Array.from({ length: width }, (_, c) => [head?.[c], ...rows.map((r) => r[c])].map(alignOf).find(Boolean) ?? 'left');
  const shown = (cells) => Array.from({ length: width }, (_, c) => cellOf(cells[c]));
  return { head: head && shown(head), rows: rows.map(shown), width, align };
}

// The table with its head and rows passed through `edit(cells, r)` (r is HEAD for the head).
function mapCells(block, edit) {
  const next = { ...block };
  if (Array.isArray(block.head) && block.head.length) next.head = edit([...block.head], HEAD);
  next.rows = (block.rows ?? []).map((row, r) => withCells(row, edit([...rowCells(row)], r)));
  return next;
}

// A new empty cell for column c: [], or { content: [], align } when the column has one.
const blank = (align) => (align && align !== 'left' ? { content: [], align } : []);
const pad = (cells, n) => {
  for (let i = 0; i < n; i += 1) if (!Object.hasOwn(cells, i)) cells[i] = [];
  return cells;
};

/** The table with cell (r, c) holding `text` (r is HEAD for the head row); null for a cell with marks or links. */
export function setCell(block, r, c, text) {
  if (!gridOf(block)) return null;
  const write = (cell) => {
    if (typeof cell === 'string') return text;
    if (isMap(cell) && typeof cell.text === 'string') return { ...cell, text };
    const nodes = text === '' ? [] : [{ type: 'text', value: text }];
    return isMap(cell) ? { ...cell, content: nodes } : nodes;
  };
  const target = r === HEAD ? (block.head?.length ? block.head : null) : rowCells(block.rows?.[r] ?? null);
  if (!Array.isArray(target) || !(c >= 0) || !cellOf(target[c]).plain) return null;
  return mapCells(block, (cells, at) => {
    if (at !== r) return cells;
    pad(cells, c + 1)[c] = write(cells[c]);
    return cells;
  });
}

// spans moved for `count` (+1 or -1) rows or columns at `at`; a span whose anchor is removed is dropped.
function shiftSpans(block, key, at, count) {
  if (!Array.isArray(block.spans)) return block;
  const size = key === 'row' ? 'rowspan' : 'colspan';
  const spans = block.spans.flatMap((s) => {
    const n = isMap(s) ? Number(s[key]) : NaN;
    if (!Number.isInteger(n)) return [s];
    const span = Number.isInteger(Number(s[size])) && Number(s[size]) > 1 ? Number(s[size]) : 1;
    if (count > 0) {
      if (n >= at) return [{ ...s, [key]: n + 1 }];
      return n + span > at ? [{ ...s, [size]: span + 1 }] : [s];
    }
    if (n === at) return span > 1 ? [{ ...s, [size]: span - 1 }] : [];
    if (n > at) return [{ ...s, [key]: n - 1 }];
    return n + span > at ? [{ ...s, [size]: span - 1 }] : [s];
  });
  return { ...block, spans };
}

/** The table with an empty row put in at body index `at` (its cells take their column's align). */
export function addRow(block, at) {
  const grid = gridOf(block);
  if (!grid) return null;
  const rows = [...(block.rows ?? [])];
  rows.splice(at, 0, grid.align.map(blank));
  return shiftSpans({ ...block, rows }, 'row', at, 1);
}

/** The table without body row `r`. */
export function removeRow(block, r) {
  if (!gridOf(block) || !Number.isInteger(r) || !Object.hasOwn(block.rows ?? [], r)) return null;
  return shiftSpans({ ...block, rows: block.rows.filter((_, i) => i !== r) }, 'row', r, -1);
}

/** The table with an empty column put in at index `at`, its cols entry too. */
export function addColumn(block, at) {
  const grid = gridOf(block);
  if (!grid) return null;
  const next = mapCells(block, (cells) => {
    pad(cells, Math.min(at, grid.width)).splice(at, 0, []);
    return cells;
  });
  if (Array.isArray(block.cols) && (at === 0 || Object.hasOwn(block.cols, at - 1))) next.cols = [...block.cols.slice(0, at), {}, ...block.cols.slice(at)];
  return shiftSpans(next, 'col', at, 1);
}

/** The table without column `c`: its cells, its cols entry and its align go. The last column stays. */
export function removeColumn(block, c) {
  const grid = gridOf(block);
  if (!grid || grid.width < 2 || !(c >= 0 && c < grid.width)) return null;
  const next = mapCells(block, (cells) => cells.filter((_, i) => i !== c));
  if (Array.isArray(block.cols) && Object.hasOwn(block.cols, c)) next.cols = block.cols.filter((_, i) => i !== c);
  return shiftSpans(next, 'col', c, -1);
}

/** The table with a head row (its first row moves up into head) or without one (head moves down to the first row). */
export function setHeadRow(block, on) {
  const grid = gridOf(block);
  if (!grid || Boolean(grid.head) === Boolean(on)) return grid ? block : null;
  const { head, ...rest } = block;
  const rows = block.rows ?? [];
  if (!on) return shiftSpans({ ...rest, rows: [head, ...rows] }, 'row', 0, 1);
  if (!rows.length) return { ...block, head: grid.align.map(blank), rows: [] };
  return shiftSpans({ ...block, head: [...rowCells(rows[0])], rows: rows.slice(1) }, 'row', 0, -1);
}

/** The table with column `c` aligned `align` (left, center or right) on each of its cells; left is the default, so it drops align. */
export function setAlign(block, c, align) {
  if (!gridOf(block) || !ALIGNS.includes(align)) return null;
  const set = (cell) => {
    if (align !== 'left') {
      if (isMap(cell)) return { ...cell, align };
      return { content: typeof cell === 'string' ? (cell === '' ? [] : [{ type: 'text', value: cell }]) : (cell ?? []), align };
    }
    if (!isMap(cell) || !('align' in cell)) return cell;
    const { align: _, ...rest } = cell;
    return Object.keys(rest).length === 1 && Array.isArray(rest.content) ? rest.content : rest;
  };
  return mapCells(block, (cells) => {
    if (align === 'left' && !Object.hasOwn(cells, c)) return cells;
    pad(cells, c + 1)[c] = set(cells[c]);
    return cells;
  });
}
