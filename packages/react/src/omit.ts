// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// The `omitTypes` option: copies of a block list without blocks of the chosen
// types, wherever they sit, walking the same child lists the depth cap walks
// (a section's blocks, a callout's body, a tab, a list item's children).

import { MAX_DEPTH, isMap } from './inline'
import { BLOCK_SLOTS, EACH, updatePath } from './blocks/depth'

/** `blocks` without any block whose `type` is one of the strings in `types`, at any depth. */
export function omitBlocks<T>(blocks: T[], types: readonly unknown[]): T[] {
  const drop = new Set(types.filter((t): t is string => typeof t === 'string'))
  if (drop.size === 0) return blocks
  const keep = (b: unknown) => !(isMap(b) && typeof b.type === 'string' && drop.has(b.type))
  const walk = (block: unknown, depth: number): unknown => {
    // Past the cap the depth cap swaps the block for its notice, so nothing below is read.
    if (!isMap(block) || depth >= MAX_DEPTH || typeof block.type !== 'string') return block
    return (BLOCK_SLOTS.get(block.type) ?? []).reduce<unknown>((acc, path) => {
      const last = path.length - 1
      if (path[last] !== EACH) return updatePath(acc, path, (c) => walk(c, depth + 1))
      return updatePath(acc, path.slice(0, last), (list) =>
        Array.isArray(list) ? list.filter(keep).map((c) => walk(c, depth + 1)) : list,
      )
    }, block)
  }
  return blocks.filter(keep).map((b) => walk(b, 0) as T)
}
