// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// One whole HTML page around a render, so a server that does not run React
// (Express, an Astro endpoint) serves a doc without writing its own shell.

import { renderPortableDocument } from './PortableDoc'
import type { Block, PortableDocProps, PortableDocument } from './PortableDoc'
import { escapeAttr, escapeHtml } from './inline'
import { rootAttrs } from './root-attrs'

export interface PageOptions extends Omit<PortableDocProps, 'value'> {
  /** The page's `<title>`; else the doc's `title`; else `PortableDoc`. */
  title?: string
  /** A stylesheet written inline in a `<style>`. */
  css?: string
  /** A stylesheet linked by URL in a `<link rel="stylesheet">`. */
  cssHref?: string
}

const nonBlank = (s: unknown): string | undefined =>
  typeof s === 'string' && s.trim() ? s.trim() : undefined

const titleOf = (value: unknown): string | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? nonBlank((value as { title?: unknown }).title)
    : undefined

/**
 * A whole `<!doctype html>` page: the title (option, else the doc's `title`,
 * else `PortableDoc`), the stylesheet inline from `css` or linked from
 * `cssHref`, and the render inside the `bp-paper-surface` div.
 */
export function renderPage(
  value: Block[] | PortableDocument | null | undefined,
  options: PageOptions = {},
): string {
  const { title, css, cssHref, className, lang, dir, ...render } = options
  const a = rootAttrs(value, { lang, dir })
  const cls = className ? `bp-paper-surface ${className}` : 'bp-paper-surface'
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(nonBlank(title) ?? titleOf(value) ?? 'PortableDoc')}</title>`,
  ]
  if (typeof cssHref === 'string' && cssHref) head.push(`<link rel="stylesheet" href="${escapeAttr(cssHref)}">`)
  if (typeof css === 'string' && css) head.push(`<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}\n</style>`)
  const attrs =
    `class="${escapeAttr(cls)}"` +
    (a.lang ? ` lang="${escapeAttr(a.lang)}"` : '') +
    (a.dir ? ` dir="${escapeAttr(a.dir)}"` : '')
  return `<!doctype html>
<html${a.lang ? ` lang="${escapeAttr(a.lang)}"` : ''}>
<head>
${head.join('\n')}
</head>
<body>
<div ${attrs}>${renderPortableDocument(value, render)}</div>
</body>
</html>
`
}
