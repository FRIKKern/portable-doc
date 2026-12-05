// SPDX-License-Identifier: Apache-2.0
// `portable-doc table`: sort, transpose, add or remove a column of, or drop the empty rows from one
// table block, by its id or block path. Cells move whole, so their marks, links and align go with them;
// the column edits are MCP apply_ops' own table actions (ops/table.js). --to-chart and --from-chart swap a
// table of numbers and a chart block (table-chart.js), as the lsp's Make a chart and Show as table do.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { Refused, editTableWith } from '../table-core.js';
import { chartToTable, tableToChart } from '../table-chart.js';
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
  --to-chart            in place of an action: make the table a chart block. It needs a head row,
                        labels (or dates) in the first column and numbers in the rest, read as
                        render --table-tools sorts them (1,234, 12%, $5); each number column is a
                        series named by its head cell, the labels axes.xLabels; dates, month names
                        or numbers in order make a line chart, anything else bars. A cell that is
                        not a number refuses it
  --from-chart          in place of an action: make the chart back into a table, a column per series
  -o, --output <file>   write the doc to this file, not stdout; never the input
  --write               rewrite the file itself, laid out as format lays it out
Exit: 0 changed, 1 no such table (or chart), a column the table has not (naming its columns), a
table these edits cannot change, or a changed doc that would not validate, 2 usage error, unreadable
file, bad JSON, not a doc, a doc whose repeated key or inexact number a rewrite would change, or a
file that cannot be written.`;

export { Refused };

export const flags = { '--to-chart': 'toChart', '--from-chart': 'fromChart', '--desc': 'desc', '--numeric': 'numeric', '--after': 'after=', '--output': 'output=', '-o': 'output=', '--write': 'write' };

// Each action and how many words it takes after it.
const ACTIONS = { sort: 1, transpose: 0, 'add-column': 1, 'remove-column': 1, 'drop-empty-rows': 0 };

/**
 * `block`, a table, after `action` (sort, transpose, add-column, remove-column, drop-empty-rows) with its
 * column or title `word` and `opts` ({ desc, numeric, after }): { table, did }, as table-core.js does it.
 * Throws Refused for a column it has not or a table these edits cannot change. The MCP table tool runs this too.
 */
export async function editTable(block, action, word, opts) {
  return editTableWith(await import('../ops/table.js'), block, action, word, opts);
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const [file, key, action, ...words] = files;
  const chart = opts.toChart || opts.fromChart;
  if (chart) {
    if (opts.toChart && opts.fromChart) throw new UsageError('give --to-chart or --from-chart, not both');
    if (files.length !== 2) throw new UsageError(files.length < 2 ? 'give a file and a table or chart id or block path' : '--to-chart and --from-chart take no action');
    if (opts.desc || opts.numeric || opts.after !== undefined) throw new UsageError('--desc, --numeric and --after go with an action, not a chart');
  } else if (files.length < 3) throw new UsageError('give a file, a table id or block path, and an action: sort, transpose, add-column, remove-column or drop-empty-rows');
  if (file === '-') throw new UsageError('table edits a file, so give a file, not stdin');
  if (!chart && !Object.hasOwn(ACTIONS, action)) throw new UsageError(`unknown action "${shown(action)}": give sort, transpose, add-column, remove-column or drop-empty-rows`);
  if (!chart && words.length !== ACTIONS[action]) throw new UsageError(ACTIONS[action] ? `${action} takes one ${action === 'add-column' ? 'title' : 'column'}` : `${action} takes no more words`);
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
  const want = opts.fromChart ? 'chart' : 'table';
  if (found.block.type !== want) return io.stderr(`${input.name}: ${shown(found.path)} is a ${shown(String(found.block.type))} block, not a ${want}\n`), 1;
  let done;
  if (chart) {
    const made = opts.toChart ? tableToChart(found.block) : chartToTable(found.block);
    if (made.reason) return io.stderr(`${input.name}: ${want} ${shown(found.path)}: ${shown(made.reason)}\n`), 1;
    done = { table: made.block, did: opts.toChart ? `made a ${made.block.kind === 'line' ? 'line' : 'bar'} chart` : 'made a table' };
  } else try {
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
  io.stdout(`${shown(output)}: ${want} ${shown(found.path)} ${done.did}\n`);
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
\`--write\` it prints the doc.

\`--to-chart\`, in place of an action, makes a table of numbers a chart block:
the first column's labels become the x labels, each other column a series
named by its head cell, numbers read as \`render --table-tools\` sorts them
(1,234, 12%, $5). Dates, month names or numbers in order in the first column
make a line chart, anything else a bar chart; a cell that is not a number, such
as "n/a", exits 1 naming it. \`--from-chart\` turns a chart back into a table.
The lsp offers the same as Make a chart and Show as table.`;
