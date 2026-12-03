// SPDX-License-Identifier: Apache-2.0
// `portable-doc table`: sort, transpose, add or remove a column of, or drop the empty rows of one table
// block, found by its block path or id, and keep the doc valid. Cells move whole, so their marks and
// links go with them; the row helpers are the ones the MCP apply_ops table ops use.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { mapRows, rowCells, withCells } from '../../mcp/ops/table.js';
import { NUMBER } from '../csv-read.js';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { getBlock } from './get.js';

export const order = 7.82;
export const synopsis = '<file> <path-or-id> <sort, transpose, add-column, remove-column or drop-empty-rows>';
export const summary = 'sort, transpose, add or remove a column of, or drop the empty rows of one table, if the doc still validates';
export const usage = `Usage: portable-doc table <file> <path-or-id> sort <column> [--desc] [--numeric] [-o file | --write]
       portable-doc table <file> <path-or-id> transpose [-o file | --write]
       portable-doc table <file> <path-or-id> add-column <title> [--after <column>] [-o file | --write]
       portable-doc table <file> <path-or-id> remove-column <column> [-o file | --write]
       portable-doc table <file> <path-or-id> drop-empty-rows [-o file | --write]

Finds the table as get finds a block (a block path such as /blocks/3, else its id) and edits it.
A column is its head text or its number from 1. sort orders the body rows by a column's plain
text, code unit by code unit, the head row kept on top. transpose swaps rows and columns: the
head row becomes the first column, marked as the head column (headCol), and a head column
becomes the head row. add-column puts an empty column with the title as its head at the end,
or after a column, taking that column's align. remove-column drops one; drop-empty-rows drops
each body row with no words in it. Cells move whole, marks and links kept; a column's type and
align in cols go with it (transpose drops cols, as its columns are new). The changed doc must
validate, else its errors are listed and nothing is written. Without -o or --write it prints
the doc.
  -o, --output <file>   write the doc to this file, not stdout; never the input
  --write               rewrite the file itself, laid out as format lays it out
  --desc                sort from the last to the first
  --numeric             sort by number, read as numbers are written in JSON (12, -3.5,
                        1e3); cells that are not one number go after the rest, in order
  --after <column>      add the column after this one (by head text or number)
Exit: 0 changed, 1 no such block (names the nearest path or id), a block that is not a table
this edits, an unknown column (names the heads) or a changed doc that does not validate, 2 usage
error, unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact number a rewrite
would change, or a file that cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--write': 'write', '--desc': 'desc', '--numeric': 'numeric', '--after': 'after=' };

const ACTIONS = { sort: 1, transpose: 0, 'add-column': 1, 'remove-column': 1, 'drop-empty-rows': 0 };
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A cell's words: text and code values, at any depth of children or content. */
export function cellText(cell) {
  if (typeof cell === 'string') return cell;
  if (typeof cell === 'number' && Number.isFinite(cell)) return String(cell);
  if (Array.isArray(cell)) return cell.map(cellText).join('');
  if (!isMap(cell)) return '';
  if (typeof cell.value === 'string') return cell.value;
  if (typeof cell.text === 'string') return cell.text;
  return cellText(cell.children ?? cell.content);
}

/** Why this command cannot edit `table`, or null: the shapes it edits are a head array and rows of equal width. */
function unfit(table) {
  const other = ['columns', 'header', 'headers', 'content'].find((k) => Object.hasOwn(table, k));
  if (other) return `it keeps its cells in ${other}, which this command does not edit`;
  if (Array.isArray(table.spans) && table.spans.length) return 'it has merged cells (spans), which these edits would break';
  if (!Array.isArray(table.rows) || table.rows.length === 0) return 'it has no rows';
  if (table.head !== undefined && !Array.isArray(table.head)) return 'its head is not a list of cells';
  if (table.rows.some((r) => !Array.isArray(r) && !(isMap(r) && Array.isArray(r.cells) && !r.header))) return 'a row is not a list of cells';
  const widths = new Set([...table.rows, ...(table.head?.length ? [table.head] : [])].map((r) => rowCells(r).length));
  return widths.size === 1 ? null : 'its rows are not all as wide';
}

/** The 0-based index `name` gives (head text, else a number from 1), or { error }. */
function columnOf(table, name) {
  const head = table.head?.length ? table.head.map((c) => cellText(c).trim()) : [];
  const width = rowCells(table.rows[0]).length;
  const exact = head.indexOf(name.trim());
  if (exact >= 0) return exact;
  const folded = head.findIndex((h) => h.toLowerCase() === name.trim().toLowerCase());
  if (folded >= 0) return folded;
  if (/^[1-9]\d*$/.test(name) && Number(name) <= width) return Number(name) - 1;
  const heads = head.length ? `; the heads are ${head.map((h) => shown(h)).join(', ')}` : '';
  return { error: `no column ${shown(name)}: give a head's text or a number from 1 to ${width}${heads}` };
}

const emptyCell = (cell) => cellText(cell).trim() === '' && !(Array.isArray(cell) ? cell : isMap(cell) ? (cell.content ?? [cell]) : []).some((n) => isMap(n) && !['text', 'code'].includes(n.type));
const alignOf = (x) => (isMap(x) && typeof x.align === 'string' ? x.align : undefined);
const spliceCols = (table, fun) => (Array.isArray(table.cols) ? { ...table, cols: fun(table.cols) } : table);

/** Sort the body rows by column `at`, stable; with numeric, cells that are no number go last. */
export function sortRows(table, at, { desc = false, numeric = false } = {}) {
  const key = (row) => cellText(rowCells(row)[at]).trim();
  const keyed = table.rows.map((row, i) => ({ row, i, k: key(row), n: numeric && NUMBER.test(key(row)) ? Number(key(row)) : null }));
  const sign = desc ? -1 : 1;
  keyed.sort((a, b) => {
    if (numeric && (a.n === null) !== (b.n === null)) return a.n === null ? 1 : -1;
    const d = numeric && a.n !== null ? a.n - b.n : a.k < b.k ? -1 : a.k > b.k ? 1 : 0;
    return d === 0 ? a.i - b.i : sign * d;
  });
  return { ...table, rows: keyed.map((x) => x.row) };
}

/** Rows become columns: the head row the first column (headCol), a head column the head row. */
export function transpose(table) {
  const head = table.head?.length ? [rowCells(table.head)] : [];
  const grid = [...head, ...table.rows.map(rowCells)];
  const turned = grid[0].map((_, j) => grid.map((r) => r[j]));
  const { head: _h, headCol, cols: _c, ...rest } = table;
  const out = { ...rest, ...(headCol === true ? { head: turned[0] } : {}), rows: headCol === true ? turned.slice(1) : turned };
  return head.length ? { ...out, headCol: true } : out;
}

/** An empty column titled `title` at index `at`, with the align of the column before it. */
export function addColumn(table, title, at) {
  const before = at - 1;
  const align = before >= 0 ? alignOf(table.cols?.[before]) : undefined;
  const empty = (cells) => {
    const own = before >= 0 ? alignOf(cells[before]) : undefined;
    return cells.toSpliced(at, 0, own ? { content: [], align: own } : []);
  };
  const added = mapRows(table, empty);
  const words = title === '' ? [] : [{ type: 'text', value: title }];
  const head = added.head?.length ? withCells(added.head, rowCells(added.head).with(at, isMap(rowCells(added.head)[at]) ? { ...rowCells(added.head)[at], content: words } : words)) : added.head;
  return spliceCols({ ...added, ...(head === undefined ? {} : { head }) }, (cols) => (cols.length >= at ? cols.toSpliced(at, 0, { type: 'text', ...(align ? { align } : {}) }) : cols));
}

export const removeColumn = (table, at) => spliceCols(mapRows(table, (cells) => cells.toSpliced(at, 1)), (cols) => cols.toSpliced(at, 1));

export const dropEmptyRows = (table) => ({ ...table, rows: table.rows.filter((r) => !rowCells(r).every(emptyCell)) });

/** Edit `table` by `action`: { table, said } or { error }. */
function edit(table, action, word, opts) {
  if (action === 'transpose') return { table: transpose(table), said: ['transposed', ''] };
  if (action === 'drop-empty-rows') {
    const next = dropEmptyRows(table);
    const n = table.rows.length - next.rows.length;
    return n === table.rows.length ? { error: 'every body row is empty; nothing would be left' } : { table: next, said: ['dropped empty rows from', `: ${n} gone`] };
  }
  if (action === 'add-column') {
    if (!table.head?.length) return { error: 'it has no head row to hold the title' };
    const after = opts.after === undefined ? rowCells(table.rows[0]).length - 1 : columnOf(table, opts.after);
    return after.error ? after : { table: addColumn(table, word, after + 1), said: ['added a column to', `: ${shown(word)}`] };
  }
  const at = columnOf(table, word);
  if (at.error) return at;
  if (action === 'sort') return { table: sortRows(table, at, opts), said: ['sorted', ` by ${shown(word)}`] };
  if (rowCells(table.rows[0]).length === 1) return { error: 'it has one column, and a table keeps at least one' };
  return { table: removeColumn(table, at), said: ['removed a column from', `: ${shown(word)}`] };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const [file, key, action, word, ...extra] = files;
  if (file === '-') throw new UsageError('give a doc file; table does not read stdin');
  if (files.length < 3 || !Object.hasOwn(ACTIONS, action)) throw new UsageError('give a file, a table path or id, and sort, transpose, add-column, remove-column or drop-empty-rows');
  if (files.length !== 3 + ACTIONS[action] || extra.length) throw new UsageError(ACTIONS[action] ? `${action} takes one ${action === 'add-column' ? 'title' : 'column'}` : `${action} takes nothing after it`);
  if (key === '') throw new UsageError('give a block path or id');
  if ((opts.desc || opts.numeric) && action !== 'sort') throw new UsageError('--desc and --numeric go with sort');
  if (opts.after !== undefined && action !== 'add-column') throw new UsageError('--after goes with add-column');
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  const output = opts.write ? file : opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (!opts.write && output !== null && sameFile(file, output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  const found = getBlock(Array.isArray(input.doc) ? input.doc : input.doc.blocks, key);
  if (!found.block) {
    const what = key.startsWith('/') ? 'no block at' : 'no block with id';
    return io.stderr(`${input.name}: ${what} ${shown(key)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 1;
  }
  const where = `${input.name}: ${shown(found.path)}`;
  if (found.block.type !== 'table') return io.stderr(`${where} is a ${shown(String(found.block.type))}, not a table\n`), 1;
  const why = unfit(found.block);
  if (why) return io.stderr(`${where}: not changed, as ${why}\n`), 1;
  const done = edit(found.block, action, word, opts);
  if (done.error) return io.stderr(`${where}: not changed: ${done.error}\n`), 1;
  // In place, so the doc holds the edited table where the old one was.
  for (const field of Object.keys(found.block)) delete found.block[field];
  Object.assign(found.block, done.table);
  const result = validate(input.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    return io.stderr(`${input.name}: not changed, the doc would not validate\n`), 1;
  }
  if (output === null) return io.stdout(jsonText(input.doc)), 0;
  try {
    fs.writeFileSync(output, jsonText(input.doc));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stdout(`${shown(output)}: ${done.said[0]} table ${shown(found.path)}${done.said[1]}\n`);
  return 0;
}

export const readme = `## Table

\`\`\`console
$ npx portable-doc table prices.json prices sort Price --numeric --desc --write
prices.json: sorted table /blocks/1 by Price
$ npx portable-doc table prices.json prices add-column Notes --after 2 -o out.json
out.json: added a column to table /blocks/1: Notes
\`\`\`

The common jobs on one table block, without rewriting its nested JSON by
hand: \`sort <column>\` orders the body rows by a column (\`--desc\` from the
last, \`--numeric\` by number as JSON writes numbers, cells that are no number
last), the head row kept on top; \`transpose\` swaps rows and columns, the head
row becoming the first column (\`headCol\`); \`add-column <title>\` adds an empty
column at the end or \`--after <column>\`, with that column's align;
\`remove-column <column>\` drops one; \`drop-empty-rows\` drops each body row
with no words in it. A column is its head text or its number from 1; an
unknown one exits 1 naming the heads. The table is found by its block path or
id, as \`get\` finds a block. Cells move whole, so their marks and links are
kept, and a column's type and align in \`cols\` go with it. A table with merged
cells (\`spans\`), keyed \`columns\` or rows of different widths is left as it
is (exit 1). The changed doc must validate, else nothing is written (exit 1).
Without \`-o\` or \`--write\` it prints the doc.`;
