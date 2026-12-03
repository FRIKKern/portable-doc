// SPDX-License-Identifier: Apache-2.0
// Checklists in `portable-doc lsp`: a code lens above each checklist (a list with task: true, at any depth)
// reading "3 of 5 done", counted by the tasks command's item walk; and, on a checklist, the code actions
// Check all and Uncheck all, and Check this item on the item under the cursor. Each edit sets the checked
// field (an item without one gets it as check-item gives it) and is laid out as format writes it.
// A doc over MAX_DOC_BYTES gets none, and at most MAX_CHECKLISTS checklists a doc are looked at.

import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { tasks } from './commands/tasks.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const MAX_CHECKLISTS = 500;
// Its own sub-kind, so a client asking for refactors gets them and the block refactors stay apart.
const KIND = 'refactor.rewrite.checklist';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The lens title for a checklist's counts. */
export const doneTitle = (done, total) => `${done} of ${total} done`;

/** `item` with its checked field set, as check-item writes it: words become { content }, a string { text }. */
const checkedItem = (item, checked) => (isMap(item) ? { ...item, checked } : Array.isArray(item) ? { content: item, checked } : { text: String(item), checked });

/** Each checklist of `text`: { pointer, start, end, items: [{ checked }] }, at most MAX_CHECKLISTS; null for a doc it does not look at. */
function checklists(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  const lists = new Map();
  for (const row of tasks(Array.isArray(doc) ? doc : doc.blocks)) {
    let list = lists.get(row.path);
    if (!list) {
      if (lists.size >= MAX_CHECKLISTS) break;
      const pointer = docPointer(doc, row.path);
      const start = offsets.get(pointer);
      list = start === undefined ? null : { pointer, start: start + shift, end: valueEnd(body, start) + shift, items: [] };
      lists.set(row.path, list);
    }
    list?.items.push(row);
  }
  return { parsed, offsets, lists: [...lists.values()].filter(Boolean) };
}

/** One lens a checklist, on the line its list starts: "N of M done". */
export function checklistLenses(text) {
  const found = checklists(text);
  if (!found) return [];
  const starts = lineStarts(text);
  return found.lists.map((l) => {
    const at = positionAt(starts, l.start);
    return { range: { start: at, end: at }, command: { title: doneTitle(l.items.filter((r) => r.checked).length, l.items.length), command: '' } };
  });
}

/** Check all, Uncheck all and Check this item for `params` (an LSP codeAction request's) over `text`, on the innermost checklist under the cursor. */
export function checklistActions(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  const found = checklists(text);
  if (!found || lossyAt(found.parsed.body)) return [];
  const { parsed, offsets, lists } = found;
  const starts = lineStarts(text);
  // The cursor in a line's indent counts as on the line's first value.
  let offset = offsetAt(text, starts, params.range?.start);
  while (offset < text.length && (text[offset] === ' ' || text[offset] === '\t')) offset++;
  // A nested checklist starts after the one holding it: the last that holds the cursor is the innermost.
  const list = lists.filter((l) => l.start <= offset && offset <= l.end).at(-1);
  if (!list) return [];
  const block = list.pointer.split('/').slice(1).reduce((node, step) => node?.[step.replace(/~1/g, '/').replace(/~0/g, '~')], parsed.doc);
  const uri = params.textDocument.uri;
  // `value` laid out as format writes it, in the place of the JSON value at `from` (an offset in the body).
  const edit = (from, value) => {
    const start = from + parsed.shift;
    const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, start).line]))[0];
    const newText = laidWith(value, '  ').trimEnd().replace(/\n/g, `\n${indent}`);
    return { changes: { [uri]: [{ range: { start: positionAt(starts, start), end: positionAt(starts, valueEnd(parsed.body, from) + parsed.shift) }, newText }] } };
  };
  const all = (checked) => edit(list.start - parsed.shift, { ...block, items: block.items.map((item) => checkedItem(item, checked)) });
  const actions = [];
  if (list.items.some((r) => !r.checked)) actions.push({ title: 'Check all', kind: KIND, edit: all(true) });
  if (list.items.some((r) => r.checked)) actions.push({ title: 'Uncheck all', kind: KIND, edit: all(false) });
  const index = block.items.findIndex((_, i) => {
    const at = offsets.get(`${list.pointer}/items/${i}`);
    return at !== undefined && at + parsed.shift <= offset && offset <= valueEnd(parsed.body, at) + parsed.shift;
  });
  if (index !== -1 && !list.items[index].checked) {
    actions.push({ title: 'Check this item', kind: KIND, edit: edit(offsets.get(`${list.pointer}/items/${index}`), checkedItem(block.items[index], true)) });
  }
  return actions;
}
