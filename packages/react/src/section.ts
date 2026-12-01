// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// The `section` option: one top-level heading and the blocks under it, cut as
// the MCP section tool and `render --section` cut it.

import type { Block } from './inline'

const isMap = (v: unknown): v is Block => typeof v === 'object' && v !== null && !Array.isArray(v)
const isHeading = (b: unknown) =>
  isMap(b) && typeof b.type === 'string' && /^(heading|h[1-6])$/.test(b.type)

/** A heading's level: h1–h6 by name, else a whole number or digit string 1 to 6, else 2. */
function levelOf(b: Block): number {
  const named = /^h([1-6])$/.exec(b.type)
  if (named) return Number(named[1])
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2
}

/**
 * The top-level heading whose `id` is `id` and each block after it up to the
 * next heading of the same or a higher level. `[]` when the first top-level
 * block with that id is missing or not a heading.
 */
export function sectionOf(blocks: Block[], id: string): Block[] {
  const from = blocks.findIndex((b) => isMap(b) && b.id === id)
  if (from === -1 || !isHeading(blocks[from])) return []
  const level = levelOf(blocks[from])
  let to = from + 1
  while (to < blocks.length && !(isHeading(blocks[to]) && levelOf(blocks[to]) <= level)) to++
  return blocks.slice(from, to)
}
