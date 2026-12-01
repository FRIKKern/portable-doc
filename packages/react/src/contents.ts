// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// contents — the `contents` option's nav: a nested list of links to the doc's headings,
// with the ids headingIds writes (headingAnchors), written before the blocks.

import { escapeAttr, escapeHtml } from './inline'
import type { HeadingAnchor } from './heading-anchors'

/** The deepest heading level `contents` lists: `true` is 3, `{ depth: 1 | 2 | 3 }` that level, else 0 (off). */
export function contentsDepth(raw: unknown): number {
  if (raw === true) return 3
  const depth = raw && typeof raw === 'object' ? (raw as { depth?: unknown }).depth : undefined
  return depth === 1 || depth === 2 || depth === 3 ? depth : 0
}

/** `<nav class="bp-contents">` linking each heading down to `depth`, nested by level; '' with none. */
export function contentsNav(anchors: HeadingAnchor[], depth: number, t: (english: string) => string): string {
  const open: number[] = []
  let html = ''
  for (const a of anchors) {
    if (a.level > depth) continue
    while (open.length && open[open.length - 1]! > a.level) {
      html += '</li></ol>'
      open.pop()
    }
    if (open.length && open[open.length - 1] === a.level) html += '</li>'
    else {
      html += '<ol class="bp-contents__list">'
      open.push(a.level)
    }
    html += `<li class="bp-contents__item"><a href="#${escapeAttr(a.id)}">${escapeHtml(a.text || a.id)}</a>`
  }
  if (!open.length) return ''
  html += '</li></ol>'.repeat(open.length)
  return `<nav class="bp-contents" aria-label="${escapeAttr(t('Contents'))}">${html}</nav>`
}
