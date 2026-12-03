// SPDX-License-Identifier: Apache-2.0
// Refactors for `portable-doc lsp` on the block under the cursor: a paragraph becomes an info callout
// (Make callout) or a list with one item per line (Split into list, at two lines or more); a list becomes
// a task list (Make checklist) and back (Make plain list); a callout gives way to its content as a
// paragraph and its body blocks (Unwrap callout). Items and task items are shaped as apply_ops'
// add-item and check-item write them. Each edit replaces the block's JSON as format lays it out,
// keeps the block id, and is offered only when the new blocks validate. A doc over MAX_DOC_BYTES gets none.

import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

const KIND = 'refactor.rewrite';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (value) => ({ type: 'text', value });
// The fields every block type has that a rewrite carries over: its id first.
const kept = (b) => Object.fromEntries(['id', 'role', 'locked'].filter((k) => Object.hasOwn(b, k)).map((k) => [k, b[k]]));
const words = (b) => (Array.isArray(b.content) && b.content.length ? b.content : typeof b.text === 'string' && b.text.trim() !== '' ? [text(b.text)] : null);
const textKey = (n) => (!isMap(n) ? null : typeof n.value === 'string' ? 'value' : typeof n.text === 'string' ? 'text' : null);

/** Inline content cut at each hard break ("\n" in a text node, or a break node) into lines, each trimmed; blank lines dropped. */
export function lines(content) {
  const out = [[]];
  for (const n of content) {
    if (isMap(n) && (n.type === 'hardBreak' || n.type === 'break')) out.push([]);
    else if (textKey(n) && n.type === 'text') n[textKey(n)].split(/\r\n|\r|\n/).forEach((part, i) => (i && out.push([]), part !== '' && out.at(-1).push({ ...n, [textKey(n)]: part })));
    else out.at(-1).push(n);
  }
  const trim = (line) => {
    const [first, last] = [line[0], line.at(-1)];
    if (textKey(first) && first.type === 'text') line[0] = { ...first, [textKey(first)]: first[textKey(first)].trimStart() };
    if (textKey(last) && last.type === 'text') line[line.length - 1] = { ...line.at(-1), [textKey(last)]: line.at(-1)[textKey(last)].trimEnd() };
    return line.filter((n) => !(textKey(n) && n.type === 'text' && n[textKey(n)] === ''));
  };
  return out.map(trim).filter((line) => line.length);
}

const taskItem = (item) => (isMap(item) ? { ...item, checked: item.checked === true } : Array.isArray(item) ? { content: item, checked: false } : { text: String(item), checked: false });
function plainItem(item) {
  if (!isMap(item)) return item;
  const { checked, ...rest } = item;
  const keys = Object.keys(rest);
  if (keys.length === 1 && Array.isArray(rest.content)) return rest.content;
  if (keys.length === 1 && typeof rest.text === 'string') return [text(rest.text)];
  return rest;
}

/** The refactors for `block`, each { title, blocks }, the blocks that take its place; `many` when its place holds more than one. */
export function rewrites(block, many) {
  const out = [];
  if (block.type === 'paragraph') {
    const content = words(block);
    if (content) out.push({ title: 'Make callout', blocks: [{ ...kept(block), type: 'callout', tone: 'info', content }] });
    const items = content ? lines(content) : [];
    if (items.length >= 2) out.push({ title: 'Split into list', blocks: [{ ...kept(block), type: 'list', items }] });
  } else if (block.type === 'list' && Array.isArray(block.items) && block.items.length) {
    const { task, ...rest } = block;
    if (task === true) out.push({ title: 'Make plain list', blocks: [{ ...rest, items: block.items.map(plainItem) }] });
    else out.push({ title: 'Make checklist', blocks: [{ ...rest, task: true, items: block.items.map(taskItem) }] });
  } else if (block.type === 'callout') {
    const content = words(block);
    const body = Array.isArray(block.slots?.body) ? block.slots.body : [];
    if (content && (many || body.length === 0)) out.push({ title: 'Unwrap callout', blocks: [{ ...kept(block), type: 'paragraph', content }, ...body] });
  }
  return out.filter((r) => validate(r.blocks).ok);
}

/** The refactor code actions for the block under params.range.start in `text`, when params.context.only asks for refactors. */
export function convertActions(text, params) {
  if (params.context?.only && !params.context.only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const at = offsetAt(text, starts, params.range?.start) - shift;
  const offsets = pointerOffsets(body);
  let found = null;
  // The innermost block whose JSON holds the cursor.
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (block, blockPath) => {
    const pointer = docPointer(doc, blockPath);
    const start = offsets.get(pointer);
    if (start === undefined || start > at || (found && start < found.start)) return;
    const end = valueEnd(body, start);
    if (at <= end) found = { block, pointer, start, end };
  });
  if (!found) return [];
  const many = /\/\d+$/.test(found.pointer);
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, found.start + shift).line]))[0];
  const laid = (b) => jsonSafe(JSON.stringify(b, null, 2)).replace(/\n/g, `\n${indent}`);
  const uri = params.textDocument.uri;
  const range = { start: positionAt(starts, found.start + shift), end: positionAt(starts, found.end + shift) };
  return rewrites(found.block, many).map((r) => ({ title: r.title, kind: KIND, edit: { changes: { [uri]: [{ range, newText: r.blocks.map(laid).join(`,\n${indent}`) }] } } }));
}
