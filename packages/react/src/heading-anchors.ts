// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// headingAnchors: every heading a headingIds render writes, with the anchor id it gets, so a
// site builds its own sidebar without parsing HTML.

import { type Block, inlineText, str } from './inline'
import { renderPortableDocument, type PortableDocument } from './PortableDoc'
import type { CoreBlockRenderer } from './blocks/chrome'
import { namesOf, readItem } from '../../text/read-aliases.js'

/** One heading of a doc: its level (1 to 3), its plain text and its anchor id. */
export interface HeadingAnchor {
  level: number
  text: string
  id: string
}

const HEADING_TYPES = ['heading', 'h1', 'h2', 'h3'] as const

// The heading emitter's level (core.ts): h1/h2/h3 take it from the type, heading from a
// `level` of 1 to 3, else 2.
function levelOf(b: Block): number {
  if (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') return Number(b.type.slice(1))
  const raw = b.level
  return raw === 1 || raw === 2 || raw === 3 || raw === '1' || raw === '2' || raw === '3' ? Number(raw) : 2
}

// The heading emitter's body (core.ts paragraphInline): a type whose `text` is an old name for
// `content` reads through the alias table; else a non-empty `content`, else `text`.
function bodyOf(b: Block): unknown {
  if (typeof b.type === 'string' && namesOf(b.type, 'content').length > 1) {
    const { name, value } = readItem(b, b.type, 'content')
    if (Array.isArray(value)) return value
    return name === 'content' ? '' : str(value)
  }
  if (Array.isArray(b.content) && b.content.length) return b.content
  return str(b.text)
}

/**
 * Every heading of `value` in render order, nested ones included, as `{ level, text, id }`.
 * The id is the one `renderPortableDocument(value, { headingIds: true })` writes: the render
 * itself runs, so the two never part. A doc without headings gives `[]`.
 */
export function headingAnchors(value: Block[] | PortableDocument | null | undefined): HeadingAnchor[] {
  const found: { level: number; text: string }[] = []
  let seen = new Set<string>()
  const note: CoreBlockRenderer = (block, ctx, renderDefault) => {
    seen = ctx.headingIds ?? seen
    found.push({ level: levelOf(block), text: inlineText(bodyOf(block)) })
    return renderDefault()
  }
  renderPortableDocument(value, {
    headingIds: true,
    blockOverrides: Object.fromEntries(HEADING_TYPES.map((t) => [t, note])),
  })
  // Each heading's render adds exactly one id to the set, and a set keeps insertion order.
  const ids = [...seen]
  return found.map((h, i) => ({ ...h, id: ids[i] ?? '' }))
}
