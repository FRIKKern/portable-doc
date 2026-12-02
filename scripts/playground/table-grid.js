// The playground's table grid, its pure part: a table block read as a grid of cells (head row, body
// rows, each column's align) and each grid edit written as a new table block. A cell is an inline
// array, a string, or { content, align }; align rides the cell, so a column's align is set on each of
// its cells, and left drops it. A cell with marks or links is shown as its text and never rewritten.
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const ALIGNS = ['left', 'center', 'right'];

const contentOf = (cell) => (isMap(cell) ? cell.content : cell);
const isCell = (cell) => typeof cell === 'string' || Array.isArray(cell) || (isMap(cell) && (typeof cell.content === 'string' || Array.isArray(cell.content)));
const isPlainNode = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string' && Object.keys(n).length === 2;
const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((n) => (isMap(n) ? (typeof n.value === 'string' ? n.value : textOf(n.children)) : '')).join('') : '');

/** A cell as the grid shows it: { text, plain } (plain: its text is all it holds, so it can be typed in). */
export function cellOf(cell) {
  const content = contentOf(cell);
  return { text: textOf(content), plain: typeof content === 'string' || (Array.isArray(content) && content.every(isPlainNode)) };
}

/** A column's align as its cells hold it: the first cell with one, else left. */
function alignAt(table, col) {
  for (const row of [...(table.head ? [table.head] : []), ...table.rows]) {
    const a = isMap(row[col]) ? row[col].align : undefined;
    if (ALIGNS.includes(a)) return a;
  }
  return 'left';
}

/**
 * The grid of a table block: { head: cell[] | null, rows: cell[][], width, align: string[] }, cells as
 * cellOf gives them; or { why } for a table the grid cannot hold (merged cells, ragged rows, columns
 * that build the head, rows as maps), which stays in the JSON.
 */
export function gridOf(table) {
  if (!isMap(table) || table.type !== 'table') return { why: 'not a table' };
  if (Array.isArray(table.spans) && table.spans.length) return { why: 'it has merged cells' };
  if (table.columns !== undefined || table.header !== undefined) return { why: 'its head comes from columns or header' };
  const rows = table.rows ?? [];
  if (!Array.isArray(rows) || !rows.every(Array.isArray)) return { why: 'its rows are not lists of cells' };
  if (table.head !== undefined && !Array.isArray(table.head)) return { why: 'its head is not a list of cells' };
  const all = [...(table.head ? [table.head] : []), ...rows];
  const width = all[0]?.length ?? 0;
  if (all.some((row) => row.length !== width)) return { why: 'its rows have different lengths' };
  if (!all.every((row) => row.every(isCell))) return { why: 'a cell is not inline content' };
  const t = { ...table, rows };
  return {
    head: table.head ? table.head.map(cellOf) : null,
    rows: rows.map((row) => row.map(cellOf)),
    width,
    align: Array.from({ length: width }, (_, col) => alignAt(t, col)),
  };
}

const widthOf = (table) => (table.head ?? table.rows?.[0] ?? []).length;
const emptyCell = (align) => (align && align !== 'left' ? { content: [], align } : []);
const withRows = (table, edit) => {
  const next = { ...table, rows: (table.rows ?? []).map((row) => edit(row)) };
  if (Array.isArray(table.head)) next.head = edit(table.head);
  return next;
};

/** The table with cell `col` of body row `row` (row -1: the head) holding `text`; a cell with marks or links stays as it is. */
export function setCell(table, row, col, text) {
  const cell = row === -1 ? table.head?.[col] : table.rows?.[row]?.[col];
  if (cell === undefined || !cellOf(cell).plain) return table;
  const content = typeof contentOf(cell) === 'string' ? text : text === '' ? [] : [{ type: 'text', value: text }];
  const written = isMap(cell) ? { ...cell, content } : content;
  const put = (r) => r.map((c, j) => (j === col ? written : c));
  if (row === -1) return { ...table, head: put(table.head) };
  return { ...table, rows: table.rows.map((r, i) => (i === row ? put(r) : r)) };
}

/** The table with an empty row after body row `after` (-1: first), each cell keeping its column's align. */
export function addRow(table, after) {
  const rows = [...(table.rows ?? [])];
  const width = widthOf(table);
  rows.splice(after + 1, 0, width ? Array.from({ length: width }, (_, col) => emptyCell(alignAt({ ...table, rows }, col))) : [emptyCell()]);
  return { ...table, rows };
}

/** The table without body row `row`. */
export function removeRow(table, row) {
  return { ...table, rows: (table.rows ?? []).filter((_, i) => i !== row) };
}

/** The table with an empty column after column `after` (-1: first); `cols`, when it reaches there, gets an entry too. */
export function addColumn(table, after) {
  if (!widthOf(table) && !(table.rows ?? []).length && !table.head) return { ...table, rows: [[emptyCell()]] };
  const next = withRows(table, (row) => [...row.slice(0, after + 1), emptyCell(), ...row.slice(after + 1)]);
  if (Array.isArray(table.cols) && after + 1 <= table.cols.length) next.cols = [...table.cols.slice(0, after + 1), {}, ...table.cols.slice(after + 1)];
  return next;
}

/** The table without column `col`: its cells, their align, and its `cols` entry. */
export function removeColumn(table, col) {
  const next = withRows(table, (row) => row.filter((_, j) => j !== col));
  if (Array.isArray(table.cols)) next.cols = table.cols.filter((_, j) => j !== col);
  return next;
}

/** The table with a head row (on: the first body row moves up; an empty one when there is none) or without (off: the head becomes the first body row). */
export function setHeadRow(table, on) {
  const rows = table.rows ?? [];
  if (on === Array.isArray(table.head)) return table;
  if (!on) {
    const { head, ...rest } = table;
    return { ...rest, rows: [head, ...rows] };
  }
  if (rows.length) return { ...table, head: rows[0], rows: rows.slice(1) };
  return { ...table, head: [], rows };
}

/** The table with column `col` aligned `align` on each of its cells; left drops the align, back to the plain content. */
export function setAlign(table, col, align) {
  return withRows(table, (row) =>
    row.map((cell, j) => {
      if (j !== col) return cell;
      if (align === 'left') {
        if (!isMap(cell)) return cell;
        const rest = { ...cell };
        delete rest.align;
        return Object.keys(rest).length === 1 ? rest.content : rest;
      }
      return isMap(cell) ? { ...cell, align } : { content: cell, align };
    }),
  );
}
