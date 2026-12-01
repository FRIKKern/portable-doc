// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// renderPage — one whole HTML page around a render, for a server with no React of its own (an
// Express or Astro endpoint): a doctype, the doc's title, the stylesheet inline or linked, and
// the render inside the `bp-paper-surface` div.

import { renderPortableDocument, type PortableDocProps } from './PortableDoc'
import { escapeAttr, escapeHtml } from './inline'
import { rootAttrs } from './root-attrs'

export interface RenderPageOptions extends Omit<PortableDocProps, 'value'> {
  /** The page's `<title>`; else the doc's `title` (or `meta.title`), else `PortableDoc`. */
  title?: string
  /** A stylesheet written inline in a `<style>`, e.g. paper-surface.css read from disk. */
  css?: string
  /** A stylesheet's address, linked with `<link rel="stylesheet">`. */
  cssHref?: string
}

const text = (s: unknown): string | undefined => (typeof s === 'string' && s.trim() ? s : undefined)

function docTitle(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const doc = value as { title?: unknown; meta?: { title?: unknown } }
  return text(doc.title) ?? (doc.meta && typeof doc.meta === 'object' ? text(doc.meta.title) : undefined)
}

/** A whole `<!doctype html>` page holding {@link renderPortableDocument}'s render of `value`. */
export function renderPage(
  value: PortableDocProps['value'],
  options: RenderPageOptions = {},
): string {
  const { title, css, cssHref, className, lang, dir, ...render } = options
  const a = rootAttrs(value, { lang, dir })
  const cls = className ? `bp-paper-surface ${className}` : 'bp-paper-surface'
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(text(title) ?? docTitle(value) ?? 'PortableDoc')}</title>`,
  ]
  if (typeof cssHref === 'string' && cssHref) head.push(`<link rel="stylesheet" href="${escapeAttr(cssHref)}">`)
  if (typeof css === 'string' && css) head.push(`<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}\n</style>`)
  const htmlAttrs = ` lang="${escapeAttr(a.lang ?? 'en')}"${a.dir ? ` dir="${a.dir}"` : ''}`
  return `<!doctype html>
<html${htmlAttrs}>
<head>
${head.join('\n')}
</head>
<body>
<div class="${escapeAttr(cls)}">${renderPortableDocument(value, render)}</div>
</body>
</html>
`
}
