// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// The `section` option: one top-level heading and the blocks under it, cut as
// the MCP section tool and `render --section` cut it, so a docs site can make a
// page per section of one doc. The key names a heading by its `id` first, else by
// its anchor (`install` or `#install`, as headingIds writes it, counted over every heading of
// the doc, nested ones too), else by `/blocks/<n>`.

import { type Block, str } from './inline'
import { namesOf, readItem } from '../../text/read-aliases.js'
import { headingAnchorBlocks } from './heading-anchors'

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

/** A heading's body, as the heading emitter reads it (blocks/core.ts paragraphInline). */
export function headingInline(b: Block): unknown {
  if (typeof b.type === 'string' && namesOf(b.type, 'content').length > 1) {
    const { name, value } = readItem(b, b.type, 'content')
    if (Array.isArray(value)) return value
    const text = name === 'content' ? '' : str(value)
    return text !== '' ? text : []
  }
  if (Array.isArray(b.content) && b.content.length) return b.content
  const text = str(b.text)
  return text !== '' ? text : []
}

/** The top-level heading `key` names (its id, else the anchor headingIds writes on it, counted
 * over every heading of the doc, else /blocks/<n>) and each block after it up to the next heading of the same
 * or a higher level; [] when no top-level heading has it. */
export function sectionOf(blocks: Block[], key: string): Block[] {
  let from = blocks.findIndex((b) => isHeading(b) && b.id === key)
  if (from === -1) {
    const want = key.replace(/^#/, '')
    const hit = headingAnchorBlocks(blocks).find(([b, a]) => a.id === want && blocks.includes(b))
    if (hit) from = blocks.indexOf(hit[0])
  }
  const n = /^\/blocks\/(0|[1-9][0-9]*)$/.exec(key)
  if (from === -1 && n) from = Number(n[1])
  const head = blocks[from]
  if (!isHeading(head)) return []
  const level = levelOf(head)
  const to = blocks.findIndex((b, i) => i > from && isHeading(b) && levelOf(b) <= level)
  return blocks.slice(from, to === -1 ? blocks.length : to)
}
