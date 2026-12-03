// SPDX-License-Identifier: Apache-2.0
// Lists to tables and back in `portable-doc lsp`. On the innermost list under the cursor whose items all
// hold one separator (—, –, : or |, tried in that order), Convert to table makes a table with a column per
// part: every item splits as often as the item with the fewest parts allows, so a later separator stays in
// the last cell, and marks and links go with their words. The first row is the head when the first item's
// parts look like labels (plain words, at most three each, capitalised); else Convert to table with head
// makes it one. A list with nested items, a checklist, or a list inside another list's item gets neither.
// On a table of two to four columns with no spans, Convert to list makes a list whose items are the first
// cell in bold, then the other cells joined with " — "; the head row is left out. Each keeps the block's
// id, role and lock, is laid out as format writes it, and is offered only when the doc it gives validates;
// a doc over MAX_DOC_BYTES, or one a rewrite would change a value of, gets none.

import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

// Sub-kinds of the list and table refactors, so a client asking for either gets these too.
const LIST_KIND = 'refactor.rewrite.list.table';
const TABLE_KIND = 'refactor.rewrite.table.list';
const SEPARATORS = ['—', '–', ':', '|'];
// The inline nodes a split goes into: marks and links, whose words may hold a separator.
const WRAPS = new Set(['strong', 'em', 'underline', 'strikethrough', 'highlight', 'sub', 'sup', 'link', 'wikilink']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (value) => ({ type: 'text', value });
const isText = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string';
const wraps = (n) => isMap(n) && WRAPS.has(n.type) && Array.isArray(n.children);
// The fields a block keeps when it changes type: its id, role and lock.
const kept = (b) => Object.fromEntries(['id', 'role', 'locked'].filter((k) => Object.hasOwn(b, k)).map((k) => [k, b[k]]));

/** A list item's inline words, or null for an item a table cannot hold (nested items, a checked state). */
function itemWords(item) {
  if (typeof item === 'string' || typeof item === 'number') return String(item) === '' ? [] : [text(String(item))];
  if (Array.isArray(item)) return item;
  if (!isMap(item) || Object.hasOwn(item, 'children') || Object.hasOwn(item, 'checked')) return null;
  if (Array.isArray(item.content)) return item.content;
  return typeof item.text === 'string' && item.text !== '' ? [text(item.text)] : null;
}

/** `nodes` without the white space at one end (`end` true: the last), emptied text and marks dropped. */
function trimSide(nodes, end) {
  if (!nodes.length) return nodes;
  const list = [...nodes];
  const i = end ? list.length - 1 : 0;
  const n = list[i];
  let next = n;
  if (isText(n)) next = { ...n, value: end ? n.value.trimEnd() : n.value.trimStart() };
  else if (wraps(n)) next = { ...n, children: trimSide(n.children, end) };
  if ((isText(next) && next.value === '') || (wraps(next) && !next.children.length)) return trimSide(list.toSpliced(i, 1), end);
  list[i] = next;
  return list;
}

/** Inline `nodes` cut at `sep` at most `max` times, marks kept on each side: the parts, each trimmed. */
function cut(nodes, sep, max) {
  let left = max;
  const go = (list) => {
    const parts = [[]];
    const add = (pieces, make) =>
      pieces.forEach((piece, i) => {
        if (i) parts.push([]);
        const node = make(piece);
        if (node) parts.at(-1).push(node);
      });
    for (const n of list) {
      if (isText(n)) {
        const pieces = [];
        let rest = n.value;
        for (let at = rest.indexOf(sep); left > 0 && at >= 0; at = rest.indexOf(sep), left--) {
          pieces.push(rest.slice(0, at));
          rest = rest.slice(at + sep.length);
        }
        add([...pieces, rest], (piece) => (piece === '' ? null : { ...n, value: piece }));
      } else if (wraps(n)) add(go(n.children), (part) => (part.length ? { ...n, children: part } : null));
      else parts.at(-1).push(n);
    }
    return parts;
  };
  return go(nodes).map((part) => trimSide(trimSide(part, false), true));
}

/** True when `parts` read as column labels: plain words, at most three a part, each starting with a capital. */
const labels = (parts) => parts.every((p) => p.length > 0 && p.every(isText) && /^\p{Lu}\S*(?:\s+\S+){0,2}$/u.test(p.map((n) => n.value).join('')) && !/[.!?;,]$/.test(p.at(-1).value));

/** The tables list `b` converts to: [{ title, block }], none when its items share no separator. */
function toTables(b) {
  const words = b.items.map(itemWords);
  if (b.task === true || b.items.length < 2 || words.includes(null)) return [];
  const sep = SEPARATORS.find((s) => words.every((w) => cut(w, s, Infinity).length >= 2));
  if (!sep) return [];
  const width = words.reduce((n, w) => Math.min(n, cut(w, sep, Infinity).length), Infinity);
  const rows = words.map((w) => cut(w, sep, width - 1));
  const table = (head) => ({ type: 'table', ...kept(b), ...(head ? { head: rows[0], rows: rows.slice(1) } : { rows }) });
  if (labels(rows[0])) return [{ title: 'Convert to table', block: table(true) }];
  return [
    { title: 'Convert to table', block: table(false) },
    { title: 'Convert to table with head', block: table(true) },
  ];
}

/** `nodes` and `more` as one run, two text nodes where they meet made one. */
function joined(nodes, more) {
  const [last, first] = [nodes.at(-1), more[0]];
  if (isText(last) && isText(first) && Object.keys(last).length === 2 && Object.keys(first).length === 2) {
    return [...nodes.slice(0, -1), text(last.value + first.value), ...more.slice(1)];
  }
  return [...nodes, ...more];
}

/** The list table `b` converts to: [{ title, block }], none for spans, ragged rows or a width outside 2 to 4. */
function toLists(b) {
  if (Object.hasOwn(b, 'spans') || !Array.isArray(b.rows) || !b.rows.length) return [];
  const cells = b.rows.map((row) => (Array.isArray(row) ? row : isMap(row) && Array.isArray(row.cells) ? row.cells : null));
  if (cells.includes(null) || cells.some((row) => row.length !== cells[0].length) || cells[0].length < 2 || cells[0].length > 4) return [];
  const words = cells.map((row) => row.map((c) => (Array.isArray(c) ? c : isMap(c) && Array.isArray(c.content) ? c.content : null)));
  if (words.some((row) => row.includes(null))) return [];
  const items = words.flatMap(([first, ...rest]) => {
    const bold = !first.length ? [] : first.length === 1 && isMap(first[0]) && first[0].type === 'strong' ? first : [{ type: 'strong', children: first }];
    const item = rest.filter((c) => c.length).reduce((acc, c) => (acc.length ? joined(joined(acc, [text(' — ')]), c) : c), bold);
    return item.length ? [item] : [];
  });
  return items.length ? [{ title: 'Convert to list', block: { type: 'list', ...kept(b), items } }] : [];
}

/** Convert to table and Convert to list for `params` (an LSP codeAction request's) over `text`, on the innermost list or table under the cursor. */
export function listTableActions(text, params) {
  const only = params.context?.only;
  const wanted = (kind) => !only || only.some((k) => kind === k || kind.startsWith(`${k}.`));
  if (!wanted(LIST_KIND) && !wanted(TABLE_KIND)) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  // The cursor in a line's indent counts as on the line's first value.
  let offset = offsetAt(text, starts, params.range?.start);
  while (offset < text.length && (text[offset] === ' ' || text[offset] === '\t')) offset++;
  const offsets = pointerOffsets(body);
  // Blocks come parent first, so the last list or table holding the cursor is the innermost.
  let found = null;
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, path) => {
    if (b.type !== 'list' && b.type !== 'table') return;
    const pointer = docPointer(doc, path);
    const start = offsets.get(pointer);
    if (start === undefined || start + shift > offset || valueEnd(body, start) + shift < offset) return;
    found = { block: b, pointer, start };
  });
  if (!found) return [];
  const { block, pointer, start } = found;
  const isList = block.type === 'list' && Array.isArray(block.items);
  // A list inside another list's item stays a list.
  if (isList ? !wanted(LIST_KIND) || /\/items\/\d+\//.test(pointer) : !wanted(TABLE_KIND)) return [];
  const at = start + shift;
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, at).line]))[0];
  const range = { start: positionAt(starts, at), end: positionAt(starts, valueEnd(body, start) + shift) };
  const steps = pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  const kind = isList ? LIST_KIND : TABLE_KIND;
  return (isList ? toTables(block) : block.type === 'table' ? toLists(block) : []).flatMap(({ title, block: next }) => {
    const copy = JSON.parse(body);
    steps.slice(0, -1).reduce((node, step) => node[step], copy)[steps.at(-1)] = next;
    if (!validate(copy).ok) return [];
    const newText = laidWith(next, '  ').trimEnd().replace(/\n/g, `\n${indent}`);
    return [{ title, kind, edit: { changes: { [params.textDocument.uri]: [{ range, newText }] } } }];
  });
}
