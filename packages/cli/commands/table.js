// SPDX-License-Identifier: Apache-2.0
// `portable-doc table`: sort, transpose, add or remove a column of, or drop the empty rows from one
// table block, by its id or block path. Cells move whole, so their marks, links and align go with them;
// the column edits are MCP apply_ops' own table actions (packages/mcp/ops/table.js).

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { getBlock } from './get.js';
import { replaceBlock } from './set.js';

export const order = 7.82;
export const synopsis = '<file> <id-or-path> <action>';
export const summary = 'sort, transpose, add or remove a column, or drop the empty rows of one table, if the doc still validates';
export const usage = `Usage: portable-doc table <file> <id-or-path> <action> [-o file | --write]

Finds the table as get finds a block (its id, or a block path such as /blocks/3) and does one of:
  sort <column>            order the body rows by the column's plain text, compared character by
                           character with no locale, the same on every machine; the head row stays
  transpose                swap rows and columns: a head row becomes the head column (headCol) and a
                           head column the head row; cols is dropped, as no column stays a column
  add-column <title>       an empty column at the end, <title> its head cell (the table needs a head row)
  remove-column <column>   the column, its head cell and its cols entry
  drop-empty-rows          the body rows whose cells hold no words
A column is its head cell's text (any case when only one matches) or its number from 1. Cells move
whole, so marks, links and each cell's align move with them, and a cols entry (a num column, say)
follows its column. A table with merged cells (spans) is refused. The changed doc must validate,
else its errors are listed and nothing is written. Without -o or --write it prints the doc.
  --desc                sort from the largest down
  --numeric             sort by number: a cell's text read as numberText writes a number (12, -3.5,
                        1e6); cells that are not a number go last, in the order they were
  --after <column>      add-column puts the new column after this one, not at the end
  -o, --output <file>   write the doc to this file, not stdout; never the input
  --write               rewrite the file itself, laid out as format lays it out
Exit: 0 changed, 1 no such table, a column the table has not (naming its columns), a table these
edits cannot change, or a changed doc that would not validate, 2 usage error, unreadable file, bad
JSON, not a doc, a doc whose repeated key or inexact number a rewrite would change, or a file that
cannot be written.`;

export const flags = { '--desc': 'desc', '--numeric': 'numeric', '--after': 'after=', '--output': 'output=', '-o': 'output=', '--write': 'write' };

// Each action and how many words it takes after it.
const ACTIONS = { sort: 1, transpose: 0, 'add-column': 1, 'remove-column': 1, 'drop-empty-rows': 0 };

/** A table these edits cannot change, or a column it has not; its message says why. */
export class Refused extends Error {}

/** An inline list's words: text and code values, through marks and links. */
const textOf = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : Array.isArray(n.children) ? textOf(n.children) : '')).join('');
const rowCells = (row) => (Array.isArray(row) ? row : row.cells);

/** The 0-based column `word` names in projection `p`: a number from 1, else a head cell's text. */
function columnOf(p, word) {
  const width = p.rows[0].length;
  if (/^[1-9][0-9]*$/.test(word) && Number(word) <= width) return Number(word) - 1;
  const heads = (p.head ?? []).map((c) => textOf(c).trim());
  const exact = heads.indexOf(word.trim());
  if (exact >= 0) return exact;
  const loose = heads.flatMap((h, i) => (h.toLowerCase() === word.trim().toLowerCase() ? [i] : []));
  if (loose.length === 1) return loose[0];
  const has = heads.length ? `its columns are ${heads.map((h) => `"${shown(h)}"`).join(', ')}` : 'it has no head row';
  throw new Refused(`no column "${shown(word)}"; ${has}, or give a number from 1 to ${width}`);
}

/** Body row order for sort: stable, ties keep their order, and with --numeric cells that are not numbers go last. */
function sortOrder(cells, { desc, numeric }) {
  const dir = desc ? -1 : 1;
  const keys = cells.map((c) => {
    const text = textOf(c);
    return { text, n: numeric && text.trim() !== '' ? Number(text.trim()) : NaN };
  });
  const cmp = (a, b) => {
    if (!numeric) return (a.text < b.text ? -1 : a.text > b.text ? 1 : 0) * dir;
    const [fa, fb] = [Number.isFinite(a.n), Number.isFinite(b.n)];
    if (fa !== fb) return fa ? -1 : 1;
    return fa ? Math.sign(a.n - b.n) * dir : 0;
  };
  return keys.map((k, i) => i).sort((i, j) => cmp(keys[i], keys[j]));
}

/** `table` after `action`, or throws Refused; `t` is the table with an id, as the MCP table ops need one. */
async function edit(t, action, word, opts) {
  const { applyAction, mergeCells, project } = await import('../../mcp/ops/table.js');
  if (Array.isArray(t.spans) && t.spans.length) throw new Refused('it has merged cells (spans), which these edits would misplace');
  const p = project(t);
  if (!p) throw new Refused('it is not a grid these edits read: rows as wide as each other and the head, each cell inline content (edit it with set --block)');
  const width = p.rows[0].length;
  const step = (table, act) => applyAction(table, project(table).shape, act);
  const cols = Array.isArray(t.cols) ? t.cols : null;
  switch (action) {
    case 'sort': {
      const c = columnOf(p, word);
      return { table: { ...t, rows: sortOrder(p.rows.map((r) => r[c]), opts).map((i) => t.rows[i]) }, did: `sorted by column ${c + 1}` };
    }
    case 'transpose': {
      const grid = [...(p.head ? [t.head] : []), ...t.rows.map(rowCells)];
      const flipped = grid[0].map((_, j) => grid.map((r) => r[j]));
      const rest = { ...t };
      for (const k of ['head', 'headCol', 'cols']) delete rest[k];
      const out = t.headCol === true ? { ...rest, head: flipped[0], rows: flipped.slice(1) } : { ...rest, rows: flipped };
      if (p.head) out.headCol = true;
      if (!project(out)) throw new Refused('transposed, it would have no body row');
      return { table: out, did: 'transposed' };
    }
    case 'add-column': {
      if (!p.head) throw new Refused('it has no head row to hold the title');
      const at = opts.after === undefined ? width : columnOf(p, opts.after) + 1;
      let out = step(t, 'add-column');
      for (let k = width; k > at; k--) out = step(out, `left-column:${k}`);
      if (word !== '') out = mergeCells(out, project(out).shape, [{ area: 'head', row: 0, column: at, content: [{ type: 'text', value: word }] }]);
      if (cols && cols.length > at) out.cols = cols.toSpliced(at, 0, {});
      return { table: out, did: `added column ${at + 1}` };
    }
    case 'remove-column': {
      const c = columnOf(p, word);
      const out = step(t, `remove-column:${c}`);
      if (!out) throw new Refused('a table keeps at least one column');
      if (cols && cols.length > c) out.cols = cols.toSpliced(c, 1);
      return { table: out, did: `removed column ${c + 1}` };
    }
    case 'drop-empty-rows': {
      const empty = p.rows.flatMap((r, i) => (r.every((c) => textOf(c).trim() === '') ? [i] : []));
      if (empty.length === p.rows.length) throw new Refused('every body row is empty; remove the table instead');
      const out = empty.reduceRight((table, i) => step(table, `remove-row:${i}`), t);
      return { table: out, did: `dropped ${empty.length} empty row${empty.length === 1 ? '' : 's'}` };
    }
  }
}

/**
 * `block`, a table, after `action` (sort, transpose, add-column, remove-column, drop-empty-rows) with its
 * column or title `word` and `opts` ({ desc, numeric, after }): { table, did }, the table keeping its own id
 * (or none). Throws Refused for a column it has not or a table these edits cannot change. The MCP table tool runs this too.
 */
export async function editTable(block, action, word, opts) {
  // The MCP table ops address a table by its id, so one without gets a stand-in while it is edited.
  const done = await edit({ ...block, id: 'table' }, action, word, opts);
  if (Object.hasOwn(block, 'id')) done.table.id = block.id;
  else delete done.table.id;
  return done;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const [file, key, action, ...words] = files;
  if (files.length < 3) throw new UsageError('give a file, a table id or block path, and an action: sort, transpose, add-column, remove-column or drop-empty-rows');
  if (file === '-') throw new UsageError('table edits a file, so give a file, not stdin');
  if (!Object.hasOwn(ACTIONS, action)) throw new UsageError(`unknown action "${shown(action)}": give sort, transpose, add-column, remove-column or drop-empty-rows`);
  if (words.length !== ACTIONS[action]) throw new UsageError(ACTIONS[action] ? `${action} takes one ${action === 'add-column' ? 'title' : 'column'}` : `${action} takes no more words`);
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
  if (!found.block) return io.stderr(`${input.name}: no block ${key.startsWith('/') ? 'at' : 'with id'} ${shown(key)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 1;
  if (found.block.type !== 'table') return io.stderr(`${input.name}: ${shown(found.path)} is a ${shown(String(found.block.type))} block, not a table\n`), 1;
  let done;
  try {
    done = await editTable(found.block, action, words[0], opts);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return io.stderr(`${input.name}: table ${shown(found.path)}: ${error.message}\n`), 1;
  }
  replaceBlock(found.block, done.table);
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
  io.stdout(`${shown(output)}: table ${shown(found.path)} ${done.did}\n`);
  return 0;
}

export const readme = `## Table

\`\`\`console
$ npx portable-doc table prices.json prices sort Price --numeric --desc --write
prices.json: table /blocks/1 sorted by column 2
$ npx portable-doc table prices.json prices add-column Notes --after Item --write
prices.json: table /blocks/1 added column 2
\`\`\`

One table's common edits, without rewriting its nested JSON by hand: the
table is found by its id or block path, as \`get\` finds a block. \`sort
<column>\` orders the body rows by that column's plain text, compared character
by character with no locale, so every machine gives the same order (\`--numeric\` reads each cell as a
number, cells that are not one last; \`--desc\` turns it round); the head row
stays where it is. \`transpose\` swaps rows and columns, the head row becoming
the head column. \`add-column <title>\` adds an empty column with that head
cell, at the end or \`--after <column>\`; \`remove-column <column>\` removes one;
\`drop-empty-rows\` removes the body rows with no words. A column is its head
cell's text or its number from 1; one the table has not exits 1, naming its
columns. Cells move whole, so bold, links and each cell's align go with them,
and a \`cols\` entry, such as a \`num\` column's, follows its column. The changed
doc must validate, else nothing is written (exit 1). Without \`-o\` or
\`--write\` it prints the doc.`;
