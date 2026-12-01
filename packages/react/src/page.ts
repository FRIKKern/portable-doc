// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// One whole HTML page around a render, for a server without React (an Express
// or Astro endpoint): the title, the stylesheet and the `bp-paper-surface` div.

import { renderPortableDocument, type PortableDocProps } from './PortableDoc'
import { escapeAttr, escapeHtml } from './inline'
import { rootAttrs } from './root-attrs'

export interface RenderPageOptions extends Omit<PortableDocProps, 'value' | 'className'> {
  /** The page's `<title>`; else the doc's `title`; else `PortableDoc`. Escaped. */
  title?: string
  /** A stylesheet written inline in a `<style>`, such as `paper-surface.css`'s text. */
  css?: string
  /** A stylesheet's URL, linked with `<link rel="stylesheet">`. */
  cssHref?: string
}

const titleOf = (value: unknown, title: unknown): string => {
  if (typeof title === 'string' && title.trim()) return title
  const own = value && typeof value === 'object' && !Array.isArray(value) ? (value as { title?: unknown }).title : undefined
  return typeof own === 'string' && own.trim() ? own : 'PortableDoc'
}

/**
 * A whole `<!doctype html>` page: the title, the stylesheet (inline from `css`,
 * linked from `cssHref`) and {@link renderPortableDocument}'s HTML inside the
 * `bp-paper-surface` div, with the doc's `lang` and `dir` on it.
 */
export function renderPage(value: PortableDocProps['value'], options: RenderPageOptions = {}): string {
  const { title, css, cssHref, lang, dir, ...render } = options
  const a = rootAttrs(value, { lang, dir })
  const attrs = (a.lang ? ` lang="${escapeAttr(a.lang)}"` : '') + (a.dir ? ` dir="${a.dir}"` : '')
  const link = typeof cssHref === 'string' && cssHref ? `<link rel="stylesheet" href="${escapeAttr(cssHref)}">\n` : ''
  const style = typeof css === 'string' && css ? `<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}\n</style>\n` : ''
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(titleOf(value, title))}</title>
${link}${style}</head>
<body>
<div class="bp-paper-surface"${attrs}>${renderPortableDocument(value, render)}</div>
</body>
</html>
`
}
