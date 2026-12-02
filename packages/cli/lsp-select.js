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

/** The most positions one request answers in full; the rest get the empty range at their position. */
export const MAX_POSITIONS = 10000;

/** For each of `positions`, its selection range chain, innermost first; null for bad JSON. */
export function selectionRanges(text, positions) {
  const parsed = parseText(text);
  if (!parsed) return null;
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const all = [];
  for (const [pointer, start] of offsets) {
    const end = valueEnd(body, start);
    all.push({ start: start + shift, end: end + shift });
    const key = pointer === '' ? start : keyStart(body, start);
    if (key !== start) all.push({ start: key + shift, end: end + shift });
  }
  if (isRenderable(doc)) for (const s of sections(parsed, offsets)) all.push(s);
  // The spans nest (a value in its field, block, section, doc), so sorted outer-first each one's
  // parent is the nearest earlier span still open; built once, each position then costs a binary search.
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  const spans = [];
  const open = [];
  for (const s of all) {
    const last = spans.at(-1);
    if (last && last.start === s.start && last.end === s.end) continue;
    while (open.length && open.at(-1).end < s.start) open.pop();
    s.parent = open.at(-1) ?? null;
    spans.push(s);
    open.push(s);
  }
  const chainOf = (s) => (s.chain ??= { range: { start: positionAt(starts, s.start), end: positionAt(starts, s.end) }, ...(s.parent ? { parent: chainOf(s.parent) } : {}) });
  return (positions ?? []).map((position, n) => {
    if (n >= MAX_POSITIONS) return { range: { start: position, end: position } };
    const at = offsetAt(text, starts, position);
    let [lo, hi] = [0, spans.length - 1];
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (spans[mid].start <= at) lo = mid + 1;
      else hi = mid - 1;
    }
    let s = spans[hi];
    while (s && s.end < at) s = s.parent;
    return s ? chainOf(s) : { range: { start: position, end: position } };
  });
}
