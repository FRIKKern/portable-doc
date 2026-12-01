// SPDX-License-Identifier: Apache-2.0
// diff of two folders: a doc only in the old folder paired with one only in the new folder, so a
// doc that moved to a new path lists as one move, not as a removed and an added doc.
// ./diff-folders.js calls this after its path loop.

import { diffDocs } from './diff-core.js';
import { blockId, canon } from './diff-shared.js';

// A doc's top block ids, sorted, as one key; '[]' for a doc with none.
const idsKey = (doc) => JSON.stringify([...new Set(doc.blocks.map(blockId).filter((id) => id !== null))].sort());

// The relative paths of `docs` grouped by key(doc), in path order.
function groupBy(docs, key) {
  const groups = new Map();
  for (const [rel, doc] of docs) {
    const k = key(doc);
    groups.set(k, [...(groups.get(k) ?? []), rel]);
  }
  return groups;
}

/**
 * Pair `removed` with `added` relative paths: first each removed doc with the first added doc whose blocks
 * and doc keys compare equal, then a removed doc with the added doc that has the same block ids, when no
 * other unpaired doc on either side has them. `read(rel, side)` (side 0 old, 1 new) resolves to the doc as
 * compared, or null when it cannot be loaded; it then stays removed or added.
 * Resolves to [{ from, to, summary }] in `from` order, summary as diffDocs counts it.
 */
export async function pairMoved(removed, added, read) {
  if (!removed.length || !added.length) return [];
  const load = async (rels, side) => new Map((await Promise.all(rels.map(async (rel) => [rel, await read(rel, side)]))).filter(([, doc]) => doc));
  const [olds, news] = [await load(removed, 0), await load(added, 1)];
  const pairs = new Map();
  const equal = groupBy(news, canon);
  for (const [rel, doc] of olds) {
    const to = equal.get(canon(doc))?.shift();
    if (to) pairs.set(rel, to);
  }
  const paired = new Set(pairs.values());
  const left = (docs, taken) => [...docs].filter(([rel]) => !taken.has(rel));
  const newIds = groupBy(left(news, paired), idsKey);
  for (const [key, rels] of groupBy(left(olds, pairs), idsKey)) {
    const to = newIds.get(key);
    if (key !== '[]' && rels.length === 1 && to?.length === 1) pairs.set(rels[0], to[0]);
  }
  return [...pairs].sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0)).map(([from, to]) => ({ from, to, summary: diffDocs(olds.get(from), news.get(to)).summary }));
}
