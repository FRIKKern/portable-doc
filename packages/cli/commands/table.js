// SPDX-License-Identifier: Apache-2.0
// `portable-doc table`: sort, transpose, add or remove a column of, or drop the empty rows from one
// table block, by its id or block path. Cells move whole, so their marks, links and align go with them;
// the column edits are MCP apply_ops' own table actions (ops/table.js). --from-csv replaces a chart's data (chart-csv.js);
// --to-chart and --from-chart swap a table of numbers and a chart block (table-chart.js), as the lsp's
// Make a chart and Show as table do.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { outside } from '../config.js';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, readWords, sameFile, writeWords } from '../shared.js';
import path from 'node:path';
import { chartFromCsv } from '../chart-csv.js';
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
In place of an action, --from-csv <file> replaces a chart block's data from CSV as get --format csv
writes it: the first column the x labels, each other column a series named by its head cell.
--to-chart makes the table a chart block and --from-chart a chart back into a table.
A column is its head cell's text (any case when only one matches) or its number from 1. Cells move
whole, so marks, links and each cell's align move with them, and a cols entry (a num column, say)
follows its column. A table with merged cells (spans) is refused. The changed doc must validate,
else its errors are listed and nothing is written. Without -o or --write it prints the doc.
  --desc                sort from the largest down
  --numeric             sort by number: a cell's text read as numberText writes a number (12, -3.5,
                        1e6); cells that are not a number go last, in the order they were
  --after <column>      add-column puts the new column after this one, not at the end
  --from-csv <file>     a chart's series and x labels from this CSV file, inside the doc's folder, at
                        most 10,000 rows; kind, caption and the other axes stay; a value that is not a
                        number is refused, naming its line and column
  --to-chart            in place of an action: make the table a chart block. It needs a head row,
                        labels (or dates) in the first column and numbers in the rest, read as
                        render --table-tools sorts them (1,234, 12%, $5); each number column is a
                        series named by its head cell, the labels axes.xLabels; dates, month names
                        or numbers in order make a line chart, anything else bars. A cell that is
                        not a number refuses it
  --from-chart          in place of an action: make the chart back into a table, a column per series
  -o, --output <file>   write the doc to this file, not stdout; never the input
  --write               rewrite the file itself, laid out as format lays it out
Exit: 0 changed, 1 no such table or chart, a column the table has not (naming its columns), a table these
edits or --to-chart cannot change, a CSV value that is not a number, or a changed doc that would not validate, 2 usage error, unreadable file, bad
JSON, not a doc, a doc whose repeated key or inexact number a rewrite would change, a CSV file outside
the doc's folder or unreadable, or a file that cannot be written.`;

export { Refused };

export const flags = { '--to-chart': 'toChart', '--from-chart': 'fromChart', '--desc': 'desc', '--numeric': 'numeric', '--after': 'after=', '--from-csv': 'fromCsv=', '--output': 'output=', '-o': 'output=', '--write': 'write' };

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
  if (opts.fromCsv !== undefined) return fromCsv(file, key, files, opts, io);
  if (opts.toChart || opts.fromChart) return swapChart(file, key, files, opts, io);
  if (files.length < 3) throw new UsageError('give a file, a table id or block path, and an action: sort, transpose, add-column, remove-column or drop-empty-rows');
  if (file === '-') throw new UsageError('table edits a file, so give a file, not stdin');
  if (!Object.hasOwn(ACTIONS, action)) throw new UsageError(`unknown action "${shown(action)}": give sort, transpose, add-column, remove-column or drop-empty-rows`);
  if (words.length !== ACTIONS[action]) throw new UsageError(ACTIONS[action] ? `${action} takes one ${action === 'add-column' ? 'title' : 'column'}` : `${action} takes no more words`);
  if ((opts.desc || opts.numeric) && action !== 'sort') throw new UsageError('--desc and --numeric go with sort');
  if (opts.after !== undefined && action !== 'add-column') throw new UsageError('--after goes with add-column');
  const output = outputOf(file, opts);
  const at = await openBlock(file, key, 'table', io);
  if (at.status !== undefined) return at.status;
  const { input, found } = at;
  let done;
  try {
    done = await editTable(found.block, action, words[0], opts);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return io.stderr(`${input.name}: table ${shown(found.path)}: ${error.message}\n`), 1;
  }
  return save(input, found, done.table, done.did, output, io);
}

// Where the changed doc goes: the file itself (--write), another file (-o), or stdout (null).
function outputOf(file, opts) {
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  const output = opts.write ? file : opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (!opts.write && output !== null && sameFile(file, output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  return output;
}

// The doc at `file` and its block `key`, which must be a `type` block: { input, found }, or { status } once named on stderr.
async function openBlock(file, key, type, io) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), { status: 2 };
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), { status: 2 };
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), { status: 2 };
  const found = getBlock(Array.isArray(input.doc) ? input.doc : input.doc.blocks, key);
  if (!found.block) return io.stderr(`${input.name}: no block ${key.startsWith('/') ? 'at' : 'with id'} ${shown(key)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), { status: 1 };
  if (found.block.type !== type) return io.stderr(`${input.name}: ${shown(found.path)} is a ${shown(String(found.block.type))} block, not a ${type}\n`), { status: 1 };
  return { input, found };
}

// table <file> <chart> --from-csv <csv>: the chart's series and x labels from a CSV file inside the doc's folder.
async function fromCsv(file, key, files, opts, io) {
  if (files.length !== 2) throw new UsageError('--from-csv takes a file and a chart id or block path, and no action');
  if (file === '-') throw new UsageError('table edits a file, so give a file, not stdin');
  if (opts.desc || opts.numeric || opts.after !== undefined) throw new UsageError('--desc, --numeric and --after go with a table action, not --from-csv');
  const output = outputOf(file, opts);
  let csv;
  try {
    const folder = fs.realpathSync(path.dirname(path.resolve(file)));
    const real = fs.realpathSync(opts.fromCsv);
    if (outside(path.relative(folder, real))) throw new UsageError(`--from-csv ${shown(opts.fromCsv)} is outside the doc's folder`);
    csv = await read(real, io);
  } catch (error) {
    if (error instanceof UsageError) throw error;
    return io.stderr(`${shown(opts.fromCsv)}: ${readWords(error)}\n`), 2;
  }
  if (csv.failure) return io.stderr(`${shown(opts.fromCsv)}: ${csv.failure.message}\n`), 2;
  const at = await openBlock(file, key, 'chart', io);
  if (at.status !== undefined) return at.status;
  const { input, found } = at;
  let chart;
  try {
    chart = chartFromCsv(found.block, csv.text);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return io.stderr(`${shown(opts.fromCsv)}: chart ${shown(found.path)} not changed: ${error.message}\n`), 1;
  }
  return save(input, found, chart, `read ${chart.series.length} series from ${shown(opts.fromCsv)}`, output, io);
}

// table <file> <id> --to-chart / --from-chart: a table of numbers as a chart block, or a chart back as a table.
async function swapChart(file, key, files, opts, io) {
  if (opts.toChart && opts.fromChart) throw new UsageError('give --to-chart or --from-chart, not both');
  if (files.length !== 2) throw new UsageError(files.length < 2 ? 'give a file and a table or chart id or block path' : '--to-chart and --from-chart take no action');
  if (file === '-') throw new UsageError('table edits a file, so give a file, not stdin');
  if (opts.desc || opts.numeric || opts.after !== undefined) throw new UsageError('--desc, --numeric and --after go with a table action, not a chart');
  const output = outputOf(file, opts);
  const want = opts.toChart ? 'table' : 'chart';
  const at = await openBlock(file, key, want, io);
  if (at.status !== undefined) return at.status;
  const { input, found } = at;
  const made = opts.toChart ? tableToChart(found.block) : chartToTable(found.block);
  if (made.reason) return io.stderr(`${input.name}: ${want} ${shown(found.path)}: ${shown(made.reason)}\n`), 1;
  return save(input, found, made.block, opts.toChart ? `made a ${made.block.kind === 'line' ? 'line' : 'bar'} chart` : 'made a table', output, io);
}

// The doc with `found`'s block replaced by `block`, written to `output` (stdout when null) if it still validates.
function save(input, found, block, did, output, io) {
  const type = found.block.type;
  replaceBlock(found.block, block);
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
  io.stdout(`${shown(output)}: ${type} ${shown(found.path)} ${did}\n`);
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
\`--write\` it prints the doc. For a chart block, \`--from-csv <file>\` in place of an action
replaces its data from a spreadsheet's CSV, as \`get --format csv\` writes it
(\`table report.json sales --from-csv sales.csv --write\`): the first column the x labels, each other
column a series named by its head cell; its kind, caption and other axes stay. The file must be
inside the doc's folder; a value that is not a number exits 1, naming its line and column.

\`--to-chart\`, in place of an action, makes a table of numbers a chart block:
the first column's labels become the x labels, each other column a series
named by its head cell, numbers read as \`render --table-tools\` sorts them
(1,234, 12%, $5). Dates, month names or numbers in order in the first column
make a line chart, anything else a bar chart; a cell that is not a number, such
as "n/a", exits 1 naming it. \`--from-chart\` turns a chart back into a table.
The lsp offers the same as Make a chart and Show as table.`;
