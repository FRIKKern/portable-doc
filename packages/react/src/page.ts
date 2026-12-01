// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// renderPage: one whole HTML page around a render, so a non-React server (an
// Express or Astro endpoint) serves a doc without writing its own shell, as the
// CLI's render --standalone and the MCP render tool do.

import { type Block, type PortableDocProps, type PortableDocument, renderPortableDocument } from './PortableDoc'
import { escapeAttr, escapeHtml } from './inline'
import { rootAttrs } from './root-attrs'

export interface PageOptions extends Omit<PortableDocProps, 'value'> {
  /** The page's `<title>`; else the doc's own `title`, else `PortableDoc`. */
  title?: string
  /** A stylesheet written inline in a `<style>`, e.g. `@portable-doc/react/paper-surface.css` read from disk. */
  css?: string
  /** A stylesheet's address, linked with `<link rel="stylesheet">`. */
  cssHref?: string
}

const named = (s: unknown): string | undefined => (typeof s === 'string' && s.trim() ? s : undefined)

/**
 * A whole `<!doctype html>` page: the title (escaped), the stylesheet inline
 * from `css` or linked from `cssHref`, and the render inside the
 * `bp-paper-surface` div. Takes every option `renderPortableDocument` takes.
 */
export function renderPage(
  value: Block[] | PortableDocument | null | undefined,
  { title, css, cssHref, className, lang, dir, ...options }: PageOptions = {},
): string {
  const docTitle = value && typeof value === 'object' && !Array.isArray(value) && 'title' in value ? value.title : undefined
  const a = rootAttrs(value, { lang, dir })
  const cls = className ? `bp-paper-surface ${className}` : 'bp-paper-surface'
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(named(title) ?? named(docTitle) ?? 'PortableDoc')}</title>`,
    ...(named(cssHref) ? [`<link rel="stylesheet" href="${escapeAttr(cssHref)}">`] : []),
    ...(typeof css === 'string' ? [`<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}\n</style>`] : []),
  ]
  return `<!doctype html>
<html lang="${escapeAttr(a.lang ?? 'en')}"${a.dir ? ` dir="${a.dir}"` : ''}>
<head>
${head.join('\n')}
</head>
<body>
<div class="${escapeAttr(cls)}">${renderPortableDocument(value, options)}</div>
</body>
</html>
`
}
