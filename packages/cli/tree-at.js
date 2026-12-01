// SPDX-License-Identifier: Apache-2.0
// `tree --at <path>`: the branch holding one block, its ancestors then the block and what it holds.

import { tree } from './commands/tree.js';

const under = (path, at) => at.startsWith(`${path}/`);

/**
 * The rows of tree() for the block at `at`: each ancestor (ancestor: true), then the block and the
 * blocks under it down to `max` levels below and including it (ancestor: false). A path with no
 * block gives { missing, nearest }: nearest is the deepest block path on the way, or /blocks.
 */
export function branchAt(blocks, at, max = Infinity) {
  const all = tree(blocks);
  const self = all.find((r) => r.path === at);
  if (!self) {
    const nearest = all.filter((r) => under(r.path, at)).reduce((a, r) => (r.depth > a.depth ? r : a), { path: '/blocks', depth: 0 }).path;
    return { missing: at, nearest };
  }
  const rows = [];
  for (const r of all) {
    if (under(r.path, at)) rows.push({ ...r, ancestor: true });
    else if ((r === self || under(at, r.path)) && r.depth - self.depth < max) rows.push({ ...r, ancestor: false });
  }
  return { rows };
}
