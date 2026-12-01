// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// headingAnchors: the headings of a doc with the anchor ids a headingIds render writes, so a
// site can build its own sidebar without reading HTML.

import { type Block, inlineText, str } from './inline'
import { type PortableDocument, renderPortableDocument } from './PortableDoc'
import type { CoreBlockRenderer } from './blocks/chrome'
import { namesOf, readItem } from '../../text/read-aliases.js'

export interface HeadingAnchor {
  /** The heading's level in the doc, 1 to 3 (before any headingOffset). */
  level: number
  /** The heading's plain text. */
  text: string
  /** The id `renderPortableDocument(value, { headingIds: true })` writes on it, unescaped. */
  id: string
}

// The level the heading emitter uses: h1/h2/h3 by type, else `level` 1-3, else 2.
function levelOf(b: Block): number {
  const m = /^h([123])$/.exec(str(b.type))
  if (m) return Number(m[1])
  const raw = b.level
  return raw === 1 || raw === 2 || raw === 3 || raw === '1' || raw === '2' || raw === '3'
    ? Number(raw)
    : 2
}

// The heading's body as the emitter reads it: `content` through the alias table when the type
// has old names for it, else a non-empty `content` array, else `text`.
function bodyOf(b: Block): unknown {
  if (namesOf(str(b.type), 'content').length > 1) {
    const { name, value } = readItem(b, str(b.type), 'content')
    if (Array.isArray(value)) return value
    return name === 'content' ? '' : str(value)
  }
  if (Array.isArray(b.content) && b.content.length) return b.content
  return str(b.text)
}

/**
 * Every heading of `value` in render order, with its level, text and the exact anchor id that
 * `renderPortableDocument(value, { headingIds: true })` writes on it. A doc without headings
 * gives `[]`. The ids come from that render itself, so headings nested in sections, columns or
 * tabs, and repeated texts (`setup`, `setup-2`), match the page.
 */
export function headingAnchors(
  value: Block[] | PortableDocument | null | undefined,
): HeadingAnchor[] {
  const found: Array<Omit<HeadingAnchor, 'id'>> = []
  const render: { ids?: Set<string> | undefined } = {}
  const record: CoreBlockRenderer = (block, ctx, renderDefault) => {
    const html = renderDefault()
    render.ids = ctx.headingIds
    found.push({ level: levelOf(block), text: inlineText(bodyOf(block)) })
    return html
  }
  renderPortableDocument(value, {
    headingIds: true,
    blockOverrides: { heading: record, h1: record, h2: record, h3: record },
  })
  // Each heading adds exactly one id to the render's set, in render order.
  const ids = [...(render.ids ?? [])]
  return found.map((h, i) => ({ level: h.level, text: h.text, id: ids[i] ?? '' }))
}
