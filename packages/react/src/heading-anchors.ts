// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// headingAnchors — every heading a render writes, with the anchor id the headingIds option
// gives it, so a site builds its own sidebar without reading the HTML. It walks the doc
// through renderPortableDocument itself (a heading override records each heading), so the
// order and the blocks reached are the render's own.

import { type Block, inlineText, str } from './inline'
import { type PortableDocument, renderPortableDocument } from './PortableDoc'
import type { CoreBlockRenderer } from './blocks/chrome'
import { namesOf, readItem } from '../../text/read-aliases.js'
import { numberText } from '../../text/number-text.js'

/** One heading of a doc: its level (1 to 3, before any headingOffset), plain text and anchor id. */
export interface HeadingAnchor {
  level: number
  text: string
  id: string
}

// A heading's body, as the heading emitter reads it (blocks/core.ts paragraphInline).
function headingInline(b: Block): unknown {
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

// The anchor rule of headingIdAttr (blocks/core.ts): its own non-blank `id`, else a slug of
// its text, else `section`; `-2`, `-3` once `seen` holds it. The test holds the two equal.
function anchorOf(b: Block, text: string, seen: Set<string>, prefix = ''): string {
  const base =
    str(b.id).trim() ||
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '') ||
    'section'
  let id = `${prefix}${base}`
  for (let n = 2; seen.has(id); n++) id = `${prefix}${base}-${numberText(n)}`
  seen.add(id)
  return id
}

const levelOf = (b: Block): number => {
  if (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') return Number(b.type.slice(1))
  const raw = b.level
  return raw === 1 || raw === 2 || raw === 3 || raw === '1' || raw === '2' || raw === '3' ? Number(raw) : 2
}

/**
 * Every heading of `value` in render order, as `{ level, text, id }`; `id` is the anchor
 * `renderPortableDocument(value, { headingIds: true, idPrefix })` writes on it. A doc without headings gives `[]`.
 */
export function headingAnchors(
  value: Block[] | PortableDocument | null | undefined,
  options: { idPrefix?: string } = {},
): HeadingAnchor[] {
  const out: HeadingAnchor[] = []
  const seen = new Set<string>()
  const record: CoreBlockRenderer = (b, ctx, renderDefault) => {
    const text = inlineText(headingInline(b))
    out.push({ level: levelOf(b), text, id: anchorOf(b, text, seen, ctx.headingIdPrefix) })
    return renderDefault()
  }
  const blockOverrides = { heading: record, h1: record, h2: record, h3: record }
  renderPortableDocument(value, { ...options, blockOverrides })
  return out
}
