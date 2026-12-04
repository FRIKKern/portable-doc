// SPDX-License-Identifier: Apache-2.0
// The table MCP tool. tools.js lists this file as the tool table, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { getBlock } from '../../cli/commands/get.js';
import { replaceBlock } from '../../cli/commands/set.js';
import { Refused, editTable } from '../../cli/commands/table.js';
import { clip } from '../../cli/doc-section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const OPS = ['sort', 'transpose', 'add_column', 'remove_column', 'drop_empty_rows'];

export const order = 390;
export const help = 'sort, transpose, add or remove a column, or drop the empty rows of one table';
export const flow = 'packages/cli/commands/table.js editTable on a copy ─► validate ─► { doc, table, changed }';
export const readme = '| `table` | `doc`, `table` (the table\'s id, `#id` or JSON pointer such as `/blocks/3`), `op` (`sort`, `transpose`, `add_column`, `remove_column` or `drop_empty_rows`), `column` (sort and remove_column: a head cell\'s text, any case when only one matches, or its number from 1), optional `desc` and `numeric` (sort), `title` (add_column\'s head cell) and `after` (add_column: a column, else the end) | `{ doc, table, changed }`, what `portable-doc table` writes: the doc with the table edited, its JSON pointer and what was done, such as `sorted by column 2`; cells move whole, so marks, links, align and a `cols` entry go with them; a `table` that names no table, a column the table has not (naming its head cells) or a table these edits cannot change (merged cells) is `InvalidParams`; a doc that would not validate after the edit is a tool error with its `errors`, and nothing is changed |';

const quoted = (s) => JSON.stringify(clip(s));
const COLUMN = { type: ['string', 'integer'], minLength: 1, minimum: 1 };

export const schema = {
  annotations: LOCAL,
  description:
    'Edit one table of a PortableDoc as portable-doc table does, in one call, instead of rebuilding its rows with apply_ops. ' +
    'table names it by its id, #id or JSON pointer such as /blocks/3. op is one of sort, transpose, add_column, remove_column, drop_empty_rows. ' +
    'sort orders the body rows by column, character by character with no locale (numeric reads each cell as a number, those that are not one last; desc turns it round); the head row stays. ' +
    'transpose swaps rows and columns, the head row becoming the head column. add_column adds an empty column with the head cell title, at the end or after a column; remove_column removes column; drop_empty_rows removes the body rows with no words. ' +
    'A column is its head cell\'s text or its number from 1. Cells move whole, so marks, links, align and a cols entry go with them. ' +
    'Gives { doc, table, changed }: the edited doc, the table\'s JSON pointer and what was done. A column the table has not is InvalidParams naming its head cells; a doc that would not validate after the edit is a tool error with its errors.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      table: { type: 'string', minLength: 1, description: "The table: its id, its id after # as a page link has it, or its JSON pointer such as /blocks/3" },
      op: { type: 'string', enum: OPS, description: 'The edit: sort, transpose, add_column, remove_column or drop_empty_rows' },
      column: { ...COLUMN, description: "For sort and remove_column: a head cell's text, or the column's number from 1" },
      desc: { type: 'boolean', default: false, description: 'For sort: from the largest down' },
      numeric: { type: 'boolean', default: false, description: 'For sort: by number, cells that are not a number last, in the order they were' },
      title: { type: 'string', description: "For add_column: the new column's head cell text" },
      after: { ...COLUMN, description: "For add_column: the column the new one follows (a head cell's text or a number from 1), not the end" },
    },
    required: ['doc', 'table', 'op'],
    additionalProperties: false,
  },
};

// Which op each optional argument goes with.
const GOES = { column: ['sort', 'remove_column'], desc: ['sort'], numeric: ['sort'], title: ['add_column'], after: ['add_column'] };

/** The column `name` gives, as the word portable-doc table takes: a head cell's text, or a number from 1. */
function word(args, name) {
  const v = args[name];
  if (typeof v === 'string' && v.trim() !== '') return v;
  if (Number.isInteger(v) && v >= 1) return String(v);
  throw bad(`${name} must be a head cell's text or a column number from 1`);
}

/** The table block `key` names in `blocks`, as get finds it, with its pointer; else InvalidParams naming the closest. */
function tableAt(blocks, key) {
  let found = getBlock(blocks, key);
  if (!found.block && key.startsWith('#') && key.length > 1) found = getBlock(blocks, key.slice(1));
  if (!found.block) throw bad(`no block ${key.startsWith('/') ? 'at' : 'with id'} ${quoted(key)}${found.near === undefined ? '' : `; did you mean ${quoted(found.near)}?`}`);
  if (found.block.type !== 'table') throw bad(`table ${quoted(key)} is a ${quoted(String(found.block.type))} block at ${found.path}, not a table`);
  return found;
}

export async function handler(args, size) {
  checkDoc(args.doc, size);
  if (typeof args.table !== 'string' || args.table === '') throw bad('table must be the table\'s id, #id or JSON pointer such as /blocks/3');
  if (!OPS.includes(args.op)) throw bad(`op must be one of ${OPS.join(', ')}`);
  const { op } = args;
  for (const [name, ops] of Object.entries(GOES)) {
    if (Object.hasOwn(args, name) && !ops.includes(op) && args[name] !== false) throw bad(`${name} goes with ${ops.join(' and ')}, not ${op}`);
  }
  for (const name of ['desc', 'numeric']) if (Object.hasOwn(args, name) && typeof args[name] !== 'boolean') throw bad(`${name} must be true or false`);
  let given = '';
  if (op === 'sort' || op === 'remove_column') {
    if (!Object.hasOwn(args, 'column')) throw bad(`${op} needs column, a head cell's text or a column number from 1`);
    given = word(args, 'column');
  }
  if (op === 'add_column') {
    if (typeof args.title !== 'string') throw bad('add_column needs title, the new head cell\'s text ("" for an empty one)');
    given = args.title;
  }
  const opts = { desc: args.desc === true, numeric: args.numeric === true, after: Object.hasOwn(args, 'after') ? word(args, 'after') : undefined };

  const doc = structuredClone(args.doc);
  const found = tableAt(Array.isArray(doc) ? doc : doc.blocks, args.table);
  let done;
  try {
    done = await editTable(found.block, op.replaceAll('_', '-'), given, opts);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    throw bad(`table ${found.path}: ${error.message}`);
  }
  replaceBlock(found.block, done.table);
  const checked = validate(doc);
  if (!checked.ok) return result({ error: `the doc would not validate after the edit, so nothing was changed; explain turns the errors into words`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'table');
  return result({ doc, table: found.path, changed: done.did }, false, 'table');
}
