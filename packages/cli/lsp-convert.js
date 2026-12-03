// SPDX-License-Identifier: Apache-2.0
// Refactors of `portable-doc lsp` on the block under the cursor, of kind refactor.rewrite: a paragraph
// becomes an info callout (Make callout) or, when its hard breaks part it into two lines or more, a list
// of them (Split into list); a list becomes a checklist (Make checklist) and back (Make plain list); a
// callout gives way to its content and body blocks (Unwrap callout). The blocks are shaped as the
// apply_ops ops write them (add-item's and check-item's items, the Markdown reader's callouts and lists),
// keep the block id, and are laid out as format writes them. An action is offered only when the doc it
// gives validates; a doc over MAX_DOC_BYTES, or one a rewrite would change a value of, gets none.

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
// A block's own inline words: its content, or the old text field as one text node.
const wordsOf = (b) => (Array.isArray(b.content) ? b.content : typeof b.text === 'string' && b.text !== '' ? [text(b.text)] : []);
// The fields a block keeps when it changes type: its id, role and lock.
const kept = (b) => Object.fromEntries(['id', 'role', 'locked'].filter((k) => Object.hasOwn(b, k)).map((k) => [k, b[k]]));
const blank = (nodes) => nodes.every((n) => isMap(n) && n.type === 'text' && typeof n.value === 'string' && n.value.trim() === '');

/** Inline nodes cut at each hard break (a "\n" in a text value), nested marks kept on each side; blank lines dropped. */
export function splitLines(nodes) {
  const cut = (list) => {
    const lines = [[]];
    for (const n of list) {
      if (isMap(n) && n.type === 'text' && typeof n.value === 'string' && n.value.includes('\n')) {
        n.value.split('\n').forEach((part, i) => {
          if (i) lines.push([]);
          if (part !== '') lines.at(-1).push({ ...n, value: part });
        });
      } else if (isMap(n) && Array.isArray(n.children)) {
        cut(n.children).forEach((part, i) => {
          if (i) lines.push([]);
          if (part.length) lines.at(-1).push({ ...n, children: part });
        });
      } else lines.at(-1).push(n);
    }
    return lines;
  };
  return cut(nodes).filter((line) => line.length && !blank(line));
}

/** A list item without its checked mark, as a plain list holds it: bare words when only content (or text) is left. */
function plainItem(item) {
  if (!isMap(item)) return item;
  const { checked, ...rest } = item;
  const keys = Object.keys(rest);
  if (keys.length === 1 && Array.isArray(rest.content)) return rest.content;
  if (keys.length === 1 && typeof rest.text === 'string') return [text(rest.text)];
  return rest;
}

/** The refactors for block `b`: [{ title, blocks }], blocks being what takes its place. */
function rewrites(b) {
  const out = [];
  if (b.type === 'paragraph') {
    const words = wordsOf(b);
    out.push({ title: 'Make callout', blocks: [{ type: 'callout', ...kept(b), tone: 'info', content: words }] });
    const lines = splitLines(words);
    if (lines.length >= 2) out.push({ title: 'Split into list', blocks: [{ type: 'list', ...kept(b), ordered: false, items: lines }] });
  } else if (b.type === 'list' && Array.isArray(b.items)) {
    if (b.task !== true) {
      // As check-item gives an item its checked field: words become { content }, a string { text }.
      const items = b.items.map((it) => (isMap(it) ? { ...it, checked: it.checked === true } : Array.isArray(it) ? { content: it, checked: false } : { text: String(it), checked: false }));
      out.push({ title: 'Make checklist', blocks: [{ ...b, task: true, items }] });
    } else {
      const { task, ...rest } = b;
      out.push({ title: 'Make plain list', blocks: [{ ...rest, items: b.items.map(plainItem) }] });
    }
  } else if (b.type === 'callout') {
    const words = wordsOf(b);
    const body = Array.isArray(b.slots?.body) ? b.slots.body : [];
    const head = typeof b.title === 'string' && b.title.trim() !== '' ? [{ type: 'paragraph', content: [{ type: 'strong', children: [text(b.title)] }] }] : [];
    const first = blank(words) ? [] : [{ type: 'paragraph', content: words }];
    const blocks = [...head, ...first, ...body];
    // The callout's id goes to the first block that has none of its own, the words it opened with when there are any.
    const own = first[0] ?? head[0] ?? blocks.find((x) => isMap(x) && !Object.hasOwn(x, 'id'));
    if (own && Object.hasOwn(b, 'id') && !Object.hasOwn(own, 'id')) blocks[blocks.indexOf(own)] = { type: own.type, id: b.id, ...own };
    if (blocks.length) out.push({ title: 'Unwrap callout', blocks });
  }
  return out;
}

/** The innermost block whose JSON holds `offset`: { pointer, start, end }, or null. */
function blockAt(doc, body, shift, offset) {
  const offsets = pointerOffsets(body);
  const before = [];
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (_, blockPath) => {
    const pointer = docPointer(doc, blockPath);
    const start = offsets.get(pointer);
    if (start !== undefined && start + shift <= offset) before.push({ pointer, start: start + shift });
  });
  // Only the last block starting before the cursor, or one of its ancestors, can hold it.
  const last = before.at(-1);
  for (const c of before.reverse()) {
    if (c !== last && !last.pointer.startsWith(`${c.pointer}/`)) continue;
    const end = valueEnd(body, c.start - shift) + shift;
    if (offset <= end) return { ...c, end };
  }
  return null;
}

/** The refactor actions for `params` (an LSP codeAction request's) over `text`; [] when params.context.only leaves refactors out. */
export function convertActions(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  // The cursor in a line's indent counts as on the line's first value.
  let offset = offsetAt(text, starts, params.range?.start);
  while (offset < text.length && (text[offset] === ' ' || text[offset] === '\t')) offset++;
  const found = blockAt(doc, body, shift, offset);
  if (!found) return [];
  const cut = found.pointer.lastIndexOf('/');
  const [listPointer, index] = [found.pointer.slice(0, cut), Number(found.pointer.slice(cut + 1))];
  const listIn = (root) => listPointer.split('/').slice(1).reduce((node, step) => node?.[step.replace(/~1/g, '/').replace(/~0/g, '~')], root);
  const block = listIn(doc)?.[index];
  if (!isMap(block)) return [];
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, found.start).line]))[0];
  const laidOut = (value) => jsonSafe(JSON.stringify(value, null, 2)).replace(/\n/g, `\n${indent}`);
  const range = { start: positionAt(starts, found.start), end: positionAt(starts, found.end) };
  const uri = params.textDocument.uri;
  return rewrites(block).flatMap(({ title, blocks }) => {
    const copy = JSON.parse(body);
    const list = listIn(copy);
    list.splice(index, 1);
    blocks.forEach((x, i) => list.splice(index + i, 0, x));
    if (!validate(copy).ok) return [];
    return [{ title, kind: KIND, edit: { changes: { [uri]: [{ range, newText: blocks.map(laidOut).join(`,\n${indent}`) }] } } }];
  });
}
