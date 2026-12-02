// SPDX-License-Identifier: Apache-2.0
// Folding for `portable-doc lsp`: a range per block that spans lines, nested ones too, and one per
// top-level heading's section, from the heading to the block before the next heading of its level or higher.

import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Each top-level heading's section in a parsed doc as text offsets { start, end }, given the doc's pointer offsets. */
export function sections({ body, shift, doc }, offsets) {
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const startOf = (i) => offsets.get(docPointer(doc, `/blocks/${i}`));
  const out = [];
  blocks.forEach((b, i) => {
    if (!isMap(b) || typeof b.type !== 'string' || !isHeading(b) || startOf(i) === undefined) return;
    let last = i;
    while (last + 1 < blocks.length && !(isMap(blocks[last + 1]) && typeof blocks[last + 1].type === 'string' && isHeading(blocks[last + 1]) && levelOf(blocks[last + 1]) <= levelOf(b))) last++;
    out.push({ start: startOf(i) + shift, end: valueEnd(body, startOf(last)) + shift });
  });
  return out;
}

/** The folding ranges of `text`: each block over more than one line, and each heading section; none for bad JSON or a file that is not a doc. */
export function foldingRanges(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const spans = [];
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, blockPath) => {
    const start = offsets.get(docPointer(doc, blockPath));
    if (start !== undefined) spans.push({ start: start + shift, end: valueEnd(body, start) + shift });
  });
  const seen = new Set();
  const out = [];
  for (const s of [...spans, ...sections(parsed, offsets)]) {
    const [startLine, endLine] = [positionAt(starts, s.start).line, positionAt(starts, Math.max(s.start, s.end - 1)).line];
    if (endLine <= startLine || seen.has(`${startLine}:${endLine}`)) continue;
    seen.add(`${startLine}:${endLine}`);
    out.push({ startLine, endLine, kind: 'region' });
  }
  return out;
}
