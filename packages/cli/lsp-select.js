// SPDX-License-Identifier: Apache-2.0
// Selection ranges for `portable-doc lsp`: from the value at a position out to its field ("key": value),
// each enclosing value (block, list, parent block) and, in a doc, its top-level heading's section.

import { pointerOffsets } from './check-sarif.js';
import { isRenderable } from './shared.js';
import { sections } from './lsp-fold.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

/** Where the key before the value at `start` starts: back over the colon and the key's string. */
function keyStart(body, start) {
  let i = start - 1;
  while (i >= 0 && /\s/.test(body[i])) i--;
  if (body[i] !== ':') return start;
  for (i--; i >= 0 && /\s/.test(body[i]); i--);
  if (body[i] !== '"') return start;
  for (i--; i >= 0; i--) {
    if (body[i] !== '"') continue;
    let slashes = 0;
    while (body[i - 1 - slashes] === '\\') slashes++;
    if (slashes % 2 === 0) return i;
  }
  return start;
}

/** Positions answered per selectionRange request; any past it get an empty range at the position. */
export const MAX_SELECTION_POSITIONS = 10000;

/**
 * The spans as a tree, sorted by start (outermost first on a tie), duplicates dropped, each with its
 * innermost enclosing span as parent. Values, fields and sections nest or keep apart, so a stack finds
 * each parent in one pass.
 */
function spanTree(spans) {
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const nodes = [];
  const open = [];
  for (const s of spans) {
    const prev = nodes.at(-1);
    if (prev && prev.start === s.start && prev.end === s.end) continue;
    while (open.length && open.at(-1).end < s.end) open.pop();
    const node = { start: s.start, end: s.end, parent: open.at(-1) ?? null, chain: null };
    nodes.push(node);
    open.push(node);
  }
  return nodes;
}

/** For each of `positions`, its selection range chain, innermost first; null for bad JSON. */
export function selectionRanges(text, positions) {
  const parsed = parseText(text);
  if (!parsed) return null;
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const spans = [];
  for (const [pointer, start] of offsets) {
    const end = valueEnd(body, start);
    spans.push({ start: start + shift, end: end + shift });
    const key = pointer === '' ? start : keyStart(body, start);
    if (key !== start) spans.push({ start: key + shift, end: end + shift });
  }
  if (isRenderable(doc)) for (const s of sections(parsed, offsets)) spans.push(s);
  // Built once per request, so each position costs a search and its chain, not a walk of every value:
  // the client chooses how many positions it sends.
  const nodes = spanTree(spans);
  // Each span's chain is made once and shared by every position inside it; outermost first, without recursion.
  const chainOf = (node) => {
    const todo = [];
    for (let n = node; n && !n.chain; n = n.parent) todo.push(n);
    for (const n of todo.reverse()) n.chain = { range: { start: positionAt(starts, n.start), end: positionAt(starts, n.end) }, ...(n.parent ? { parent: n.parent.chain } : {}) };
    return node.chain;
  };
  return (positions ?? []).map((position, i) => {
    const empty = { range: { start: position, end: position } };
    if (i >= MAX_SELECTION_POSITIONS) return empty;
    const at = offsetAt(text, starts, position);
    // The last span that starts at or before `at`; the spans around `at` are it or its ancestors.
    let lo = 0;
    let hi = nodes.length - 1;
    let node = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (nodes[mid].start <= at) (node = nodes[mid]), (lo = mid + 1);
      else hi = mid - 1;
    }
    while (node && node.end < at) node = node.parent;
    return node ? chainOf(node) : empty;
  });
}
