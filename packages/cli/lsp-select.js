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
  return (positions ?? []).map((position) => {
    const at = offsetAt(text, starts, position);
    const around = spans.filter((s) => s.start <= at && at <= s.end).sort((a, b) => a.end - a.start - (b.end - b.start));
    const outward = [];
    for (const s of around) if (!outward.some((o) => o.start === s.start && o.end === s.end)) outward.push(s);
    let chain = null;
    for (const s of outward.reverse()) chain = { range: { start: positionAt(starts, s.start), end: positionAt(starts, s.end) }, ...(chain ? { parent: chain } : {}) };
    return chain ?? { range: { start: position, end: position } };
  });
}
