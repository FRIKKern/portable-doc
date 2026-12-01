// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// The `section` option: one top-level heading and the blocks under it, cut as
// the MCP section tool and `render --section` cut it, so a docs site can make a
// page per section of one doc.

import type { Block } from './inline'

const isHeading = (b: unknown): b is Block =>
  typeof b === 'object' &&
  b !== null &&
  !Array.isArray(b) &&
  typeof (b as Block).type === 'string' &&
  /^(heading|h[1-6])$/.test((b as Block).type)

/** h1..h6 by name, else a whole number or digit string 1 to 6, else 2: the CLI's levelOf. */
function levelOf(b: Block): number {
  const named = /^h([1-6])$/.exec(b.type)
  if (named) return Number(named[1])
  const raw = b.level
  const n = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : raw
  return Number.isSafeInteger(n) && (n as number) >= 1 && (n as number) <= 6 ? (n as number) : 2
}

/** The top-level heading whose `id` is `id` and each block after it up to the
 * next heading of the same or a higher level; [] when no top-level heading has it. */
export function sectionOf(blocks: Block[], id: string): Block[] {
  const from = blocks.findIndex((b) => typeof b === 'object' && b !== null && b.id === id)
  const head = blocks[from]
  if (!isHeading(head)) return []
  const level = levelOf(head)
  const ends = (b: unknown) => isHeading(b) && levelOf(b) <= level
  const to = blocks.findIndex((b, i) => i > from && ends(b))
  return blocks.slice(from, to === -1 ? blocks.length : to)
}
