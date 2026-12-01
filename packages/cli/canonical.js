// SPDX-License-Identifier: Apache-2.0
// The key order `format --canonical` lays a doc out in, with no file or process access, so the
// docs-site playground can bundle it for the browser as the command uses it.

import { eachBlock } from './block-walk.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Put `keys` (those `o` has) first in `o`, the rest after in their order. Values stay; integer-like keys stay first, as JSON objects keep them. True when the order changed. */
function keysFirst(o, keys) {
  const entries = Object.entries(o);
  const front = keys.flatMap((k) => entries.filter(([key]) => key === k));
  const rest = entries.filter(([key]) => !keys.includes(key));
  for (const [k] of entries) delete o[k];
  // defineProperty, so a "__proto__" key stays an own key, as JSON.parse made it.
  for (const [k, v] of [...front, ...rest]) Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  return Object.keys(o).some((k, i) => k !== entries[i][0]);
}

/** Order the doc's keys in place: each block's type, id first, the envelope's title, meta, blocks first. { blocks, envelope }: the blocks whose keys moved, and whether the envelope's did. */
export function reorder(doc) {
  const blocks = [];
  eachBlock(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [], (b) => blocks.push(b));
  const moved = blocks.filter((b) => keysFirst(b, ['type', 'id'])).length;
  return { blocks: moved, envelope: isMap(doc) && keysFirst(doc, ['title', 'meta', 'blocks']) };
}

/** The doc with each block's keys type, id first and the envelope's title, meta, blocks first, in place. */
export function canonical(doc) {
  reorder(doc);
  return doc;
}
