// SPDX-License-Identifier: Apache-2.0
// The docs a folder diff found only in the old folder paired with docs only in the new one, so a doc
// that moved to a new path shows as one move, not a remove and an add: first by equal content, then
// by the same block ids when only one doc on each side has them. diff-folders.js loads and prints.

import { canon, diffDocs, withoutIds } from './diff-core.js';
import { blockId } from './diff-shared.js';

// The doc's top block ids, sorted, as one key; null when no block has one.
function idsKey(doc) {
  const ids = doc.blocks.map(blockId).filter((id) => id !== null).sort();
  return ids.length ? JSON.stringify(ids) : null;
}

function groups(docs, key) {
  const by = new Map();
  for (const d of docs) {
    const k = key(d);
    if (k === null) continue;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(d);
  }
  return by;
}

/**
 * Pair removed with added docs. `gone` and `fresh` are [{ rel, doc }] in path order; under ignoreIds
 * they compare without ids, as each pair does. Resolves [{ from, to, result }] by from, result a diffDocs result.
 */
export function pairMoved(gone, fresh, ignoreIds) {
  const seen = (d) => ({ ...d, cmp: ignoreIds ? withoutIds(d.doc) : d.doc });
  const [olds, news] = [gone.map(seen), fresh.map(seen)];
  const free = new Set(news);
  const pairs = [];
  const pair = (o, n) => {
    free.delete(n);
    pairs.push({ from: o.rel, to: n.rel, result: diffDocs(o.cmp, n.cmp) });
  };
  const sameContent = groups(news, (n) => canon(n.cmp));
  const left = [];
  for (const o of olds) {
    const twin = (sameContent.get(canon(o.cmp)) ?? []).find((n) => free.has(n));
    if (twin) pair(o, twin);
    else left.push(o);
  }
  const oldIds = groups(left, (o) => idsKey(o.doc));
  const newIds = groups([...free], (n) => idsKey(n.doc));
  for (const [k, [o, ...more]] of oldIds) {
    const n = newIds.get(k);
    if (!more.length && n?.length === 1) pair(o, n[0]);
  }
  return pairs.sort((p, q) => (p.from < q.from ? -1 : p.from > q.from ? 1 : 0));
}
