// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// contentsNav — the `contents` option's list of links to a doc's headings, written before the
// blocks. It reads headingAnchors, so each link's id is the one headingIds writes on its heading.

import { escapeAttr, escapeHtml } from './inline'
import type { HeadingAnchor } from './heading-anchors'

/** The deepest heading level `contents` lists: `{ depth }` when it is 1, 2 or 3, else 3 (h1 to h3). */
export function contentsDepth(option: unknown): number {
  const d = option && typeof option === 'object' ? (option as { depth?: unknown }).depth : undefined
  return d === 1 || d === 2 ? d : 3
}

/**
 * A `<nav class="bp-contents">` of links to `anchors` up to level `depth`, one list per level
 * nested under the heading above it. Its label goes through `t`. No heading to list gives ''.
 */
export function contentsNav(anchors: HeadingAnchor[], depth: number, t: (english: string) => string): string {
  const open: number[] = []
  const top = (): number => open[open.length - 1] ?? 0
  let html = ''
  for (const a of anchors) {
    if (a.level > depth) continue
    while (top() > a.level) {
      html += '</li></ol>'
      open.pop()
    }
    if (top() === a.level) html += '</li>'
    else {
      html += '<ol class="bp-contents__list">'
      open.push(a.level)
    }
    html += `<li><a href="#${escapeAttr(a.id)}">${escapeHtml(a.text)}</a>`
  }
  if (!open.length) return ''
  for (let i = 0; i < open.length; i++) html += '</li></ol>'
  return `<nav class="bp-contents" aria-label="${escapeAttr(t('Contents'))}">${html}</nav>`
}
