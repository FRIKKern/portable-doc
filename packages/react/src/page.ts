// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// renderPage — one whole HTML page around a render, for a server that is not React (an Express
// route, an Astro endpoint): the doc's title, the stylesheet inline or linked, and the render
// inside the `bp-paper-surface` div, as the CLI's and the MCP server's standalone pages hold it.

import { renderPortableDocument, type PortableDocProps } from './PortableDoc'
import { escapeAttr, escapeHtml } from './inline'
import { rootAttrs } from './root-attrs'

export interface PageOptions extends Omit<PortableDocProps, 'value'> {
  /** The page's `<title>`; else the doc's own `title`, else `PortableDoc`. */
  title?: string
  /** A stylesheet written inline in a `<style>`, e.g. `paper-surface.css`'s text. */
  css?: string
  /** A stylesheet's address, linked with `<link rel="stylesheet">`. */
  cssHref?: string
}

const nonBlank = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')

/** The title: the option's, else a `{ blocks, title }` doc's, else `PortableDoc`. */
function titleOf(value: unknown, title: unknown): string {
  const own = value && typeof value === 'object' && !Array.isArray(value) ? (value as { title?: unknown }).title : undefined
  return nonBlank(title) || nonBlank(own) || 'PortableDoc'
}

/**
 * A whole `<!doctype html>` page: the title (escaped), the stylesheet from `css` (inline) and/or
 * `cssHref` (linked), and renderPortableDocument's HTML in a `bp-paper-surface` div with the doc's
 * `lang` and `dir`. Every other option is renderPortableDocument's.
 */
export function renderPage(value: PortableDocProps['value'], options: PageOptions = {}): string {
  const { title, css, cssHref, className, lang, dir, ...render } = options
  const a = rootAttrs(value, { lang, dir })
  const cls = className ? `bp-paper-surface ${className}` : 'bp-paper-surface'
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(titleOf(value, title))}</title>`,
    typeof cssHref === 'string' && cssHref ? `<link rel="stylesheet" href="${escapeAttr(cssHref)}">` : '',
    // A `</style` in the css would end the element early.
    typeof css === 'string' && css ? `<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}\n</style>` : '',
  ].filter(Boolean)
  const attrs = `class="${escapeAttr(cls)}"${a.lang ? ` lang="${escapeAttr(a.lang)}"` : ''}${a.dir ? ` dir="${a.dir}"` : ''}`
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
