// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// One whole HTML page around a render, for a non-React server (an Express or Astro endpoint)
// that serves a doc without writing its own shell, as the CLI and MCP each build theirs.

import { renderPortableDocument, type PortableDocProps } from './PortableDoc'
import { escapeAttr, escapeHtml } from './inline'
import { rootAttrs } from './root-attrs'

export interface RenderPageOptions extends Omit<PortableDocProps, 'value' | 'className'> {
  /** The page's `<title>`; else the doc's own `title`; else `PortableDoc`. */
  title?: string
  /** A stylesheet written inline in a `<style>`, e.g. paper-surface.css's text. */
  css?: string
  /** A stylesheet's address, linked with `<link rel="stylesheet">`. */
  cssHref?: string
}

const text = (s: unknown) => (typeof s === 'string' ? s.trim() : '')

/**
 * A whole `<!doctype html>` page: the title (escaped), the stylesheet inline from `css` or
 * linked from `cssHref`, and the render inside the `bp-paper-surface` div. Takes
 * renderPortableDocument's options, and `lang` and `dir` for the page as `<PortableDoc>` does.
 */
export function renderPage(value: PortableDocProps['value'], options: RenderPageOptions = {}): string {
  const { title, css, cssHref, lang, dir, ...render } = options
  const docTitle = value && typeof value === 'object' && !Array.isArray(value) ? (value as { title?: unknown }).title : undefined
  const name = text(title) || text(docTitle) || 'PortableDoc'
  const a = rootAttrs(value, { lang, dir })
  const link = typeof cssHref === 'string' && cssHref ? `<link rel="stylesheet" href="${escapeAttr(cssHref)}">\n` : ''
  const style = typeof css === 'string' && css ? `<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}\n</style>\n` : ''
  return `<!doctype html>
<html lang="${escapeAttr(a.lang ?? 'en')}"${a.dir ? ` dir="${escapeAttr(a.dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(name)}</title>
${link}${style}</head>
<body>
<div class="bp-paper-surface">${renderPortableDocument(value, render)}</div>
</body>
</html>
`
}
