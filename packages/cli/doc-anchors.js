// SPDX-License-Identifier: Apache-2.0
// The names a #fragment can reach in a doc: its heading anchors, as render --heading-ids writes them, and its block ids.
// Nothing Node-only, so the playground bundles it with check's link rows.

import { toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock, isHeading, levelOf } from './block-walk.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Every heading under `blocks`, in document order, nested ones too: { level, text, path, id }. `portable-doc outline` lists these. */
export function outline(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) out.push({ level: levelOf(b), text: toPlainText([b]).trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  return out;
}

/** Every heading anchor and every non-blank block id in `doc`, nested blocks too. */
export function anchorsOf(doc) {
  const blocks = blocksOf(doc);
  const names = new Set(anchors(outline(blocks)));
  eachBlock(blocks, (b) => {
    if (typeof b.id === 'string' && b.id.trim() !== '') names.add(b.id);
  });
  return names;
}
