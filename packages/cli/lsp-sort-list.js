// SPDX-License-Identifier: Apache-2.0
// Sorting a list in `portable-doc lsp`: on the innermost list under the cursor with two or more items, the
// code actions Sort items A to Z and Sort items Z to A. Items compare by their plain text, folded as find
// folds it (case, accents, letters like æ and ø), with no locale: runs of digits by number (item 2 before
// item 10), the rest by code unit; equal items keep their order. Each item moves whole, with its nested
// lists, marks, links and checked state; ordered, start and task stay as they were. The list is laid out as
// format writes it. A doc over MAX_DOC_BYTES, or one a rewrite would change a value of, gets none.

import { toPlainText } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

// Its own sub-kind, so a client asking for refactors gets them and the other list refactors stay apart.
const KIND = 'refactor.rewrite.list';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// find's fold is loaded here, not imported: a copy of the cli without packages/mcp beside it (the command
// folder tests copy cli/ alone) still loads `lsp`, and folds accents only.
const find = await import('../mcp/find.js').catch((e) => {
  if (e?.code === 'ERR_MODULE_NOT_FOUND') return null;
  throw e;
});
const fold = (s) => (find ? find.fold(s).folded : s.normalize('NFKD').replace(/\p{M}/gu, ''));

/** A list item's own words: a string or number, an inline array, or { content | text }. */
function itemText(item) {
  if (typeof item === 'string' || typeof item === 'number') return String(item);
  const content = Array.isArray(item) ? item : isMap(item) && Array.isArray(item.content) ? item.content : null;
  if (content) return toPlainText([{ type: 'paragraph', content }]);
  return isMap(item) && typeof item.text === 'string' ? item.text : '';
}

/** The key an item sorts by: its text folded, lower case, whitespace as one space, cut into digit and other runs. */
const keyOf = (item) => fold(itemText(item).replace(/\s+/g, ' ').trim()).toLowerCase().match(/\d+|\D+/g) ?? [];

/** Two keys compared with no locale: a run of digits against another by number, the rest by code unit. */
function compareKeys(x, y) {
  for (let i = 0; i < x.length && i < y.length; i++) {
    const [a, b] = [x[i], y[i]];
    if (a === b) continue;
    if (/^\d/.test(a) && /^\d/.test(b)) {
      const [p, q] = [a.replace(/^0+(?=\d)/, ''), b.replace(/^0+(?=\d)/, '')];
      if (p.length !== q.length) return p.length - q.length;
      if (p !== q) return p < q ? -1 : 1;
      continue;
    }
    return a < b ? -1 : 1;
  }
  return x.length - y.length;
}

/** Sort items A to Z and Z to A for `params` (an LSP codeAction request's) over `text`, on the innermost list under the cursor. */
export function sortListActions(text, params) {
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
  const offsets = pointerOffsets(body);
  // Blocks come parent first, so the last list holding the cursor is the innermost.
  let found = null;
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, path) => {
    if (b.type !== 'list' || !Array.isArray(b.items)) return;
    const start = offsets.get(docPointer(doc, path));
    if (start === undefined || start + shift > offset || valueEnd(body, start) + shift < offset) return;
    found = { block: b, start };
  });
  if (!found || found.block.items.length < 2) return [];
  const { block, start } = found;
  const at = start + shift;
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, at).line]))[0];
  const range = { start: positionAt(starts, at), end: positionAt(starts, valueEnd(body, start) + shift) };
  const keyed = block.items.map((item) => ({ item, key: keyOf(item) }));
  const edit = (compare) => {
    const items = keyed.toSorted(compare).map((k) => k.item);
    const newText = laidWith({ ...block, items }, '  ').trimEnd().replace(/\n/g, `\n${indent}`);
    return { changes: { [params.textDocument.uri]: [{ range, newText }] } };
  };
  return [
    { title: 'Sort items A to Z', kind: KIND, edit: edit((a, b) => compareKeys(a.key, b.key)) },
    { title: 'Sort items Z to A', kind: KIND, edit: edit((a, b) => compareKeys(b.key, a.key)) },
  ];
}
