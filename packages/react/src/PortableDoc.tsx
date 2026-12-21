// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// PortableDoc — the canonical, type-keyed PortableDocument renderer.
//
// It renders Barkpark's OWN `type`-keyed block AST (heading / paragraph / list /
// table / callout / code / … plus the data-viz, forms, and chat families) — the
// same grammar the Phoenix reader and the Go TUI render — NOT Sanity-shaped
// PortableText (that stays the legacy `PortableText` shim, untouched). It emits
// the exact `bp-*` class vocabulary Phoenix's `Render.Walk` emits at
// `style=:article`, so ONE stylesheet (`paper-surface.css`) skins Next, Astro,
// and Phoenix identically (charter D1).
//
// The block tree is a pure STRING emitter (`./blocks/registry`), mirroring the
// Elixir/Go string renderers, then mounted into a single `.bp-paper-surface`
// container via `dangerouslySetInnerHTML` — the same escape-hatch model `walk.ex`
// uses for its `_raw` nodes. Every author string is escaped at the leaf
// (`escapeHtml`/`escapeAttr`/`safeUrl`), the same security posture as Phoenix.
//
// CONTEXT-FREE by design: no hooks, no `createContext`, no client-only APIs — so
// the one entry (`index.ts`) is RSC-safe and drops into a Server Component
// untouched (charter D2/D3).

import {
  type Block,
  type InlineObjectRenderer,
  type WikilinkRenderer,
  withExternalLinks,
  withInlineObjects,
  withTooDeepNotice,
  withWikilinkRenderer,
} from './inline'
import { renderBlocks } from './blocks/registry'
import { capDepth } from './blocks/depth'
import { type ChromeStrings, type RenderCtx, makeCtx } from './blocks/chrome'
import { type UrlResolver, withUrlResolver } from './url-resolver'
import { rootAttrs, surfaceClass } from './root-attrs'
import { sectionOf } from './section'
import { omitBlocks } from './omit'
import { headingAnchors } from './heading-anchors'
import { contentsDepth, contentsNav } from './contents'

export type { Block, Inline, InlineObjectRenderer, WikilinkRenderer } from './inline'
export type { BlockAttributes, CoreBlockRenderer } from './blocks/chrome'

/** A whole document: `{ blocks }`, the shape validate, the CLI and the playground use. */
export interface PortableDocument {
  blocks: Block[]
  /** `lang` and `dir` here set `<PortableDoc>`'s root when its props do not. */
  meta?: { lang?: string; dir?: string; [key: string]: unknown }
}

export interface PortableDocProps {
  /** The type-keyed PortableDocument block array (Barkpark's block grammar), or a
   * whole `{ blocks }` document, which renders the same as its array. */
  value: Block[] | PortableDocument | null | undefined
  /** Use the Next.js starter layout with next-starter.css. Defaults to paper-surface.css. */
  look?: RenderCtx['look']
  /** Extra class(es) appended to the surface root. */
  className?: string
  /** The root's `lang`, a language tag (`he`, `pt-BR`); else the doc's `meta.lang`. */
  lang?: string
  /** The root's `dir`: `ltr`, `rtl` or `auto`; else the doc's `meta.dir`. */
  dir?: 'ltr' | 'rtl' | 'auto'
  /**
   * The renderer's chrome words in your language, keyed by the English text
   * (e.g. `{ "Recommendation: ": "Anbefaling: " }`) — the same map Barkpark's
   * renderer uses for a workspace locale. Omitted, chrome renders in English.
   */
  strings?: ChromeStrings
  /**
   * HTML renderers for inline objects (a schema's `blocks.inline` types), keyed
   * by type. Each gets the stored node and returns HTML it has escaped. A type
   * without one shows its text in a `bp-inline-object` span.
   */
  inlineObjects?: Record<string, InlineObjectRenderer>
  /**
   * Opt-in block emitters for types the core renderer does not ship, keyed by
   * block type — e.g. `fieldBlocks` from `@portable-doc/react/field-blocks` for the
   * schema field blocks. They never replace a core type.
   */
  blocks?: RenderCtx['blocks']
  /** Opt-in replacements for registered core block types. Existing `blocks`
   * remain extension-only; `renderDefault` keeps a replacement composable. */
  blockOverrides?: RenderCtx['blockOverrides']
  /** Extra escaped data-* or aria-* attributes for each block's emitted root. */
  blockAttributes?: RenderCtx['blockAttributes']
  /** Opt-in renderer for core wikilink nodes and marks. */
  wikilink?: WikilinkRenderer
  /** Give every heading an `id`: its own, else a slug of its text, unique in
   * the render (`intro`, `intro-2`). Off by default. */
  headingIds?: boolean
  /** With headingIds, written before every heading id (`post-1-install`), so two docs
   * on one page keep distinct anchors. Anything but letters, digits, - and _ is ignored. */
  idPrefix?: string
  /** Write `loading="lazy" decoding="async"` on every image, so a long doc
   * does not fetch all its pictures on open. Off by default. */
  lazyImages?: boolean
  /** Write each heading this many levels deeper (1: h1 becomes h2), capped at
   * h6, so a doc can sit under a page's own h1. A whole number 0 to 5; any
   * other value is ignored. The toc and heading ids do not change. Off (0) by default. */
  headingOffset?: number
  /** `'new-tab'`: write `target="_blank" rel="noopener noreferrer"` on every
   * http(s) link, leaving `#anchors`, relative and mailto links alone. Off by default. */
  externalLinks?: 'new-tab'
  /** Rewrites each link and media address (not `#anchors`) before it is written, still
   * through the URL check. A throw or a non-string answer keeps the address as written. */
  resolveUrl?: UrlResolver
  /** Render only the top-level heading with this `id` and the blocks under it,
   * up to the next heading of the same or a higher level. No such heading renders nothing. */
  section?: string
  /** Leave out every block of these types, at any depth (in a section, a callout's
   * body, a tab), e.g. `['chat-thinking']` for a public page. A non-array is ignored. */
  omitTypes?: string[]
  /** Write a `bp-contents` nav linking each heading, h1 to h3 (`{ depth: 2 }`: to h2), before the
   * blocks, and give the headings ids as headingIds does. No heading writes no nav. Off by default. */
  contents?: boolean | { depth?: number }
}

/**
 * Render a type-keyed PortableDocument block array to Phoenix-faithful HTML,
 * wrapped in `.bp-paper-surface` by default. Drop this into a
 * Next/Astro surface where you want the same output the Phoenix `/papers` reader
 * produces. Ship `@portable-doc/react/paper-surface.css` (or your own copy of
 * it) to skin it.
 */
export function PortableDoc({ value, className, lang, dir, ...options }: PortableDocProps) {
  const cls = surfaceClass(options.look, className)
  const html = renderPortableDocument(value, options)
  const a = rootAttrs(value, { lang, dir })
  return (
    <div className={cls} lang={a.lang} dir={a.dir} dangerouslySetInnerHTML={{ __html: html }} />
  )
}

/**
 * The pure string form of {@link PortableDoc}'s inner HTML — the joined block
 * markup WITHOUT the surface wrapper. Framework-free (no React), so
 * an Astro `set:html` / a non-React SSR surface can consume it directly, and the
 * cross-surface parity harness can compare it against the Elixir/Go golden.
 */
export function renderPortableDocument(
  value: Block[] | PortableDocument | null | undefined,
  options: Omit<PortableDocProps, 'value' | 'className' | 'lang' | 'dir'> = {},
): string {
  const ctx = makeCtx(options.strings)
  if (options.look === 'next-starter') ctx.look = options.look
  ctx.blocks = options.blocks
  ctx.blockOverrides = options.blockOverrides
  ctx.blockAttributes = options.blockAttributes
  ctx.formSeq = { n: 0 }
  if (options.headingIds || options.contents) ctx.headingIds = new Set()
  if (typeof options.idPrefix === 'string' && /^[\p{L}\p{N}_-]+$/u.test(options.idPrefix)) ctx.headingIdPrefix = options.idPrefix
  if (options.lazyImages) ctx.lazyImages = true
  const off = options.headingOffset
  if (Number.isInteger(off) && (off as number) > 0 && (off as number) <= 5) ctx.headingOffset = off
  const notice = ctx.t('Nested too deep to show')
  const all = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray(value.blocks)
      ? value.blocks
      : []
  const list = typeof options.section === 'string' ? sectionOf(all, options.section) : all
  const kept = Array.isArray(options.omitTypes) ? omitBlocks(list, options.omitTypes) : list
  const blocks = kept.map((b) => capDepth(b, notice))
  const nav = options.contents ? contentsNav(headingAnchors(kept, { idPrefix: options.idPrefix ?? '' }), contentsDepth(options.contents), ctx.t) : ''
  return nav + withUrlResolver(options.resolveUrl, () =>
    withExternalLinks(options.externalLinks, () =>
      withWikilinkRenderer(options.wikilink, () =>
        withInlineObjects(options.inlineObjects, () =>
          withTooDeepNotice(notice, () => renderBlocks(blocks, ctx)),
        ),
      ),
    ),
  )
}
