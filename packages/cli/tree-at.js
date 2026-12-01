// SPDX-License-Identifier: Apache-2.0
// `tree --at <key>`: the branch holding one block, its ancestors then the block and what it holds.

import { tree } from './commands/tree.js';
import { findKey } from './commands/get.js';

const under = (path, at) => at.startsWith(`${path}/`);

/**
 * The rows of tree() for the block `key` names, read as get reads it: a block path, else a block id,
 * else a heading's page anchor (#install). Each ancestor (ancestor: true), then the block and the
 * blocks under it down to `max` levels below and including it (ancestor: false). A miss gives
 * { missing, what, nearest }: for a path, the deepest block path on the way, or /blocks; for an id
 * or #anchor, the closest of that kind, or undefined when none is close.
 */
export function branchAt(blocks, key, max = Infinity) {
  const all = tree(blocks);
  const found = findKey(blocks, key);
  const self = found.block ? all.find((r) => r.path === found.path) : undefined;
  if (!self) {
    if (!key.startsWith('/')) return { missing: key, what: key.startsWith('#') ? 'no heading with anchor' : 'no block with id', nearest: found.near };
    const nearest = all.filter((r) => under(r.path, key)).reduce((a, r) => (r.depth > a.depth ? r : a), { path: '/blocks', depth: 0 }).path;
    return { missing: key, what: 'no block at', nearest };
  }
  const at = self.path;
  const rows = [];
  for (const r of all) {
    if (under(r.path, at)) rows.push({ ...r, ancestor: true });
    else if ((r === self || under(at, r.path)) && r.depth - self.depth < max) rows.push({ ...r, ancestor: false });
  }
  return { rows };
}
