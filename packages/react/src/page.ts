// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// One whole HTML page around a render, for a server that is not React: an
// Express or Astro endpoint returns it as is, without a shell of its own.

import { type Block, type PortableDocProps, type PortableDocument, renderPortableDocument } from './PortableDoc'
import { escapeAttr, escapeHtml } from './inline'
import { rootAttrs } from './root-attrs'

export interface RenderPageOptions extends Omit<PortableDocProps, 'value'> {
  /** The page's `<title>`; else the doc's `title`, else `PortableDoc`. Escaped. */
  title?: string
  /** A stylesheet written inline in a `<style>`, e.g. `paper-surface.css` read from disk. */
  css?: string
  /** A stylesheet linked with `<link rel="stylesheet">`, e.g. `/paper-surface.css`. */
  cssHref?: string
}

function docTitle(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const title = (value as { title?: unknown }).title
  return typeof title === 'string' && title.trim() !== '' ? title : undefined
}

/**
 * A whole `<!doctype html>` page: the title, the stylesheet (inline from `css`,
 * linked from `cssHref`, or both), and the render inside the `bp-paper-surface`
 * div that `<PortableDoc>` writes, with its `className`, `lang` and `dir`.
 */
export function renderPage(
  value: Block[] | PortableDocument | null | undefined,
  options: RenderPageOptions = {},
): string {
  const { title, css, cssHref, className, lang, dir, ...render } = options
  const name = typeof title === 'string' && title !== '' ? title : (docTitle(value) ?? 'PortableDoc')
  const a = rootAttrs(value, { lang, dir })
  const cls = typeof className === 'string' && className !== '' ? `bp-paper-surface ${className}` : 'bp-paper-surface'
  const root = `class="${escapeAttr(cls)}"${a.lang ? ` lang="${a.lang}"` : ''}${a.dir ? ` dir="${a.dir}"` : ''}`
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(name)}</title>`,
  ]
  if (typeof cssHref === 'string' && cssHref !== '') head.push(`<link rel="stylesheet" href="${escapeAttr(cssHref)}">`)
  // A `</style` in the stylesheet would end the element early: escape its slash.
  if (typeof css === 'string' && css !== '') head.push(`<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}\n</style>`)
  return `<!doctype html>
<html${a.lang ? ` lang="${a.lang}"` : ''}>
<head>
${head.join('\n')}
</head>
<body>
<div ${root}>${renderPortableDocument(value, render)}</div>
</body>
</html>
`
}
