// SPDX-License-Identifier: Apache-2.0
// Refactors for `portable-doc lsp` on the one block under the cursor: a paragraph made a callout or
// split into a list, a list made a checklist and back, a callout unwrapped into its content and body
// blocks. Each is a refactor.rewrite whose edit replaces the block's JSON as format lays it out,
// keeps the block id, and is offered only when the doc it gives validates. The shapes are the
// apply_ops ops' own: a text node { type: 'text', value }, list items as inline arrays, and a task
// list's items { content, checked } (add-item, check-item). A doc over MAX_DOC_BYTES gets none.

import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

const KIND = 'refactor.rewrite';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const words = (value) => [{ type: 'text', value }];
const BREAKS = ['hardBreak', 'break', 'hardbreak'];
// The fields a refactored block keeps from the old one: its id, role and lock.
const without = (o, key) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
const own = (b) => Object.fromEntries(['id', 'role', 'locked'].filter((k) => Object.hasOwn(b, k)).map((k) => [k, b[k]]));

/** A paragraph's or callout's inline content: its content, else its text as one text node; [] for neither. */
const inlineOf = (b) => (Array.isArray(b.content) && b.content.length ? b.content : typeof b.text === 'string' && b.text !== '' ? words(b.text) : []);

/** Inline nodes cut at each hard break node and each newline in a text node's value; blank pieces dropped. */
export function splitLines(nodes) {
  const pieces = [[]];
  for (const n of nodes) {
    if (isMap(n) && BREAKS.includes(n.type)) pieces.push([]);
    else if (isMap(n) && n.type === 'text' && typeof n.value === 'string' && n.value.includes('\n')) {
      n.value.split(/\r?\n/).forEach((value, i) => {
        if (i > 0) pieces.push([]);
        if (value !== '') pieces.at(-1).push({ ...n, value });
      });
    } else pieces.at(-1).push(n);
  }
  const blank = (piece) => piece.every((n) => isMap(n) && n.type === 'text' && typeof n.value === 'string' && n.value.trim() === '');
  return pieces.filter((piece) => piece.length && !blank(piece));
}

const plainItem = (item) => {
  if (!isMap(item)) return item;
  const rest = without(item, 'checked');
  const keys = Object.keys(rest);
  if (keys.length === 1 && Array.isArray(rest.content)) return rest.content;
  if (keys.length === 1 && typeof rest.text === 'string') return words(rest.text);
  return rest;
};
const taskItem = (item) => {
  if (Array.isArray(item)) return { content: item, checked: false };
  if (isMap(item)) return { ...item, checked: item.checked === true };
  return { content: words(String(item)), checked: false };
};

/** The refactors a block offers: [{ title, blocks }], blocks what takes its place. */
function refactors(b) {
  const out = [];
  if (b.type === 'paragraph') {
    const content = inlineOf(b);
    if (content.length) out.push({ title: 'Make callout', blocks: [{ type: 'callout', ...own(b), tone: 'info', content }] });
    const items = splitLines(content);
    if (items.length >= 2) out.push({ title: 'Split into list', blocks: [{ type: 'list', ...own(b), items }] });
  } else if (b.type === 'list' && Array.isArray(b.items)) {
    if (b.task === true) {
      out.push({ title: 'Make plain list', blocks: [{ ...without(b, 'task'), items: b.items.map(plainItem) }] });
    } else out.push({ title: 'Make checklist', blocks: [{ ...b, task: true, items: b.items.map(taskItem) }] });
  } else if (b.type === 'callout') {
    const lead = [];
    if (typeof b.title === 'string' && b.title.trim() !== '') lead.push({ type: 'paragraph', content: words(b.title) });
    const content = inlineOf(b);
    if (content.length) lead.push({ type: 'paragraph', content });
    const body = isMap(b.slots) && Array.isArray(b.slots.body) ? b.slots.body : [];
    const blocks = [...lead, ...body];
    // The callout's id goes to the first block in its place; one that has its own id would lose it.
    if (blocks.length && (!Object.hasOwn(b, 'id') || !Object.hasOwn(blocks[0], 'id'))) out.push({ title: 'Unwrap callout', blocks: [{ type: blocks[0].type, ...own(b), ...blocks[0] }, ...blocks.slice(1)] });
  }
  return out;
}

/**
 * The refactors for the block under params.range.start in `text` (the innermost one there), each a
 * code action of kind refactor.rewrite with a WorkspaceEdit, kept only when params.context.only asks
 * for its kind and the doc it gives validates.
 */
export function convertActions(text, params) {
  const wanted = !params.context?.only || params.context.only.some((k) => KIND === k || KIND.startsWith(`${k}.`));
  if (!wanted || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const at = offsetAt(text, starts, params.range?.start) - shift;
  const offsets = pointerOffsets(body);
  let found = null;
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (block, blockPath) => {
    const pointer = docPointer(doc, blockPath);
    const start = offsets.get(pointer);
    if (start === undefined || at < start) return;
    const end = valueEnd(body, start);
    if (at <= end && (!found || start >= found.start)) found = { block, pointer, start, end };
  });
  if (!found) return [];
  const cut = found.pointer.lastIndexOf('/');
  const [parentPointer, index] = [found.pointer.slice(0, cut), Number(found.pointer.slice(cut + 1))];
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, found.start + shift).line]))[0];
  const range = { start: positionAt(starts, found.start + shift), end: positionAt(starts, found.end + shift) };
  const actions = [];
  for (const { title, blocks } of refactors(found.block)) {
    if (blocks.length > 1 && !Number.isInteger(index)) continue;
    // The doc as the edit leaves it, checked before the action is offered.
    const after = JSON.parse(body);
    const parent = parentPointer.split('/').slice(1).reduce((node, step) => node?.[step.replace(/~1/g, '/').replace(/~0/g, '~')], after);
    if (!Array.isArray(parent) && blocks.length > 1) continue;
    if (Array.isArray(parent)) {
      parent.splice(index, 1);
      blocks.forEach((b, i) => parent.splice(index + i, 0, b));
    } else parent[found.pointer.slice(cut + 1).replace(/~1/g, '/').replace(/~0/g, '~')] = blocks[0];
    if (!validate(after).ok) continue;
    const newText = blocks.map((b) => jsonSafe(JSON.stringify(b, null, 2)).replace(/\n/g, `\n${indent}`)).join(`,\n${indent}`);
    actions.push({ title, kind: KIND, edit: { changes: { [params.textDocument.uri]: [{ range, newText }] } } });
  }
  return actions;
}
