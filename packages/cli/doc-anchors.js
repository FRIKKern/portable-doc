// SPDX-License-Identifier: Apache-2.0
// The names a #fragment can reach in a doc: its heading anchors, as render --heading-ids writes them, and its block ids.

import { anchors } from './anchors.js';
import { eachBlock, outline } from './commands/outline.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Every heading anchor and every non-blank block id in `doc`, nested blocks too. */
export function anchorsOf(doc) {
  const blocks = blocksOf(doc);
  const names = new Set(anchors(outline(blocks)));
  eachBlock(blocks, (b) => {
    if (typeof b.id === 'string' && b.id.trim() !== '') names.add(b.id);
  });
  return names;
}
