// SPDX-License-Identifier: Apache-2.0
// `ids --rename`: give one block a new id and point the doc's own #links to the old id at the new one,
// so a renamed heading does not leave dead #anchors behind.

import { eachBlock } from './block-walk.js';
import { moved } from './commands/relink.js';
import { addresses } from './link-list.js';
import { closest } from './shared.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Words naming the ids nearest `id`: the one within 2 edits, else the first few the doc has. */
function nearest(id, ids) {
  const near = closest(id, ids.keys());
  if (near !== undefined) return `; did you mean ${shown(near)}?`;
  if (!ids.size) return '; no block has an id';
  const some = [];
  for (const k of ids.keys()) if (some.length < 5) some.push(shown(k));
  return `; its ids: ${some.join(', ')}${ids.size > 5 ? ', …' : ''}`;
}

/**
 * Change the id of the block whose id is `from` to `to`, in place, and rewrite each address in the
 * doc equal to #from (link marks, link nodes, an action's href) to #to. { path, links }: the block's
 * path and how many addresses moved. { refused }: why not, with the doc left as it was.
 */
export function renameId(doc, from, to) {
  const blocks = blocksOf(doc);
  const ids = new Map();
  const found = [];
  eachBlock(blocks, (block, path) => {
    if (typeof block.id !== 'string') return;
    if (!ids.has(block.id)) ids.set(block.id, path);
    if (block.id === from) found.push({ block, path });
  });
  if (from.trim() === '' || to.trim() === '') return { refused: 'an id cannot be empty' };
  if (!found.length) return { refused: `no block has id ${shown(from)}${nearest(from, ids)}` };
  if (found.length > 1) return { refused: `${found.length} blocks have id ${shown(from)} (${found.map((f) => shown(f.path)).join(', ')}), so a #link to it is not one block's` };
  if (ids.has(to)) return { refused: `id ${shown(to)} is already used, at ${shown(ids.get(to))}` };
  const places = addresses(blocks).filter((a) => moved(a.href, `#${from}`, `#${to}`) !== null);
  found[0].block.id = to;
  for (const a of places) for (const set of a.sets) set(`#${to}`);
  return { path: found[0].path, links: places.length };
}
