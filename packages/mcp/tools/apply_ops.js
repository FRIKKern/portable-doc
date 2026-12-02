// SPDX-License-Identifier: Apache-2.0
// The apply_ops MCP tool. tools.js lists this file as the tool apply_ops, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { applyOps } from '../ops/apply.js';
import { TABLE_OPS } from '../ops/intents.js';
import { VIEWS, diffView } from '../diff-ids.js';
import { DOC, LOCAL, bad, checkDoc, checkDecoded, result, viewOf } from '../tool-kit.js';

export const order = 40;
export const help = 'apply a batch of edit ops, all or nothing';
export const flow = 'ops/ : Barkpark Patch + editor intents, all or nothing, duplicates judged at the end';
export const readme = '| `apply_ops` | `doc`, `ops` (≤ 100), `diff` (optional, default `false`), `view` (optional, with `diff: true`, default `rows`) | `{ ok: true, doc, check }`, `check` being the `validate` reply for the edited doc (`{ ok: true }`, or `{ ok: false, errors }` when an edit left it broken, such as a heading at level 9; the edit still stands), or a tool error `{ ok: false, index, error }`. With `diff: true` it adds `changes` and `summary`, what `diff` gives between the doc sent and the doc returned; a refused batch has none. With `view` `text`, `markdown` or `html` it adds `same` and `text`, `markdown` or `html` instead, what `diff` gives in that view; a `view` without `diff: true` is `InvalidParams`. A batch with `insert-markdown` or `replace-section` ops adds `imported: [{ index, op, ids, notices }]`, one per such op: the ids of its new top-level blocks and the import\'s notices, their paths into the doc as that op left it |';

export const MAX_OPS = 100;

export const schema = {
  annotations: LOCAL,
  description:
    'Apply a batch of edit ops to a PortableDoc, all or nothing, with Barkpark Patch semantics. Gives { ok: true, doc, check }, check being validate of the edited doc ({ ok: true } or its errors), so a doc an edit broke is seen before it is saved; a refused op is a tool error { ok: false, index, error }. With diff: true, the reply also has changes and summary, what the diff tool gives between the doc sent and the doc returned, to show a person what the batch did; with view text, markdown or html it adds what the diff tool gives in that view instead. Each op is an object with op and these fields: ' +
    'append-block { block }; insert-after { afterId, block }; patch-block { id, patch } (patch: an object of fields to set; locked and role are dropped from it, so a block keeps its own, and a locked block may be patched); ' +
    'replace-block { id, block }; remove-block { id }; move-block { id, after } (after: a top-level block id, or null for the top); ' +
    'patch-card-body { id, content } (content: the card body inline nodes); ' +
    'set-text { id, text } (the words of a heading, paragraph or quote become one plain text node); set-link { id, from, to } (every address from in that block and the blocks inside it becomes to); ' +
    "insert-markdown { markdown, after | before | at } (the Markdown read as import_markdown reads it, its blocks put after or before a block id, JSON pointer or #anchor, or at: 'end'); " +
    'replace-section { anchor, markdown, keep_heading? } (the blocks of the section that heading heads, as the section tool cuts it, become the Markdown\'s; the heading and its id stay unless keep_heading is false). ' +
    'Their new blocks get fresh ids as the ids tool gives them, and the reply adds imported: [{ index, op, ids, notices }], the new ids and the import notices of each; Markdown past the import work budget is refused. ' +
    'add-item { id, text, after? } (a plain-text item at the end of a list, or after the item at index after); check-item { id, item, checked } (true ticks, false clears the item at index item of a task list); remove-item { id, item } (drops the item at index item); move-item { id, item, to } (the item at index item ends at index to); ' +
    'patch-table-cells { id, shape, cells } (cells: [{ area: head or body, row, column, content }] in order); ' +
    'patch-table-structure { id, shape, action } (action: add-row, add-column, add-header, remove-header, or remove-row, up-row, down-row, remove-column, left-column, right-column with :index, such as remove-row:2). ' +
    "shape is the table's current shape, { v: 1, head: { state, row? }, rows: [{ kind, cells }] } (see the README); an edit against any other is refused. " +
    'row, column, :index and the after, item and to of the item ops count from 0; row counts body rows, and the head row is area head, row 0.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      ops: { type: 'array', maxItems: MAX_OPS, items: { type: 'object' }, description: `the edits, at most ${MAX_OPS}, applied in order, all or nothing; each an object with op and the fields that op takes, as the tool description lists them` },
      diff: { type: 'boolean', default: false, description: 'true adds changes and summary, the diff tool reply between the doc sent and the doc returned' },
      view: { type: 'string', enum: VIEWS, default: 'rows', description: 'with diff: true; rows (the change rows), text, markdown or html: what portable-doc diff --text, --markdown or --html prints, as { same, text | markdown | html }' },
    },
    required: ['doc', 'ops'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (!Array.isArray(args.ops)) throw bad('ops must be an array');
  if (Object.hasOwn(args, 'diff') && typeof args.diff !== 'boolean') throw bad('diff must be true or false');
  const view = viewOf(args);
  if (Object.hasOwn(args, 'view') && args.diff !== true) throw bad('view goes with diff: true');
  if (args.ops.length > MAX_OPS) throw bad(`ops holds more than ${MAX_OPS} ops`);
  if (args.ops.some((op) => TABLE_OPS.includes(op?.op))) checkDecoded(args);
  const applied = applyOps(args.doc, args.ops);
  if (!applied.ok) return result({ ok: false, index: applied.index, error: applied.error }, true, 'apply_ops');
  // The edit stands as Barkpark Patch makes it; check says whether the doc it gives still validates.
  const reply = { ok: true, doc: applied.value, check: validate(applied.value), ...(applied.imported ? { imported: applied.imported } : {}) };
  if (args.diff !== true) return result(reply, false, 'apply_ops');
  const shown = diffView(args.doc, applied.value, view);
  if (shown.error) return result({ error: shown.error }, true, 'apply_ops');
  return result({ ...reply, ...(view === 'rows' ? { changes: shown.changes, summary: shown.summary } : shown) }, false, 'apply_ops');
}
