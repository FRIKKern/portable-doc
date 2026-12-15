import type { Block } from '../inline'
import { stringOf } from '../../../text/number-text.js'

/**
 * The renderer's own words — chrome, never author content — in the caller's
 * language (task-8e96278fc4ee7097).
 *
 * Mirrors `Barkpark.PortableDoc.Render.Chrome`: the `strings` map is keyed by
 * the English text the renderer emits. A render builds ONE `RenderCtx` from it
 * and passes that ctx explicitly down every emitter, so the words never sit in
 * module state and two renders side by side on a server (RSC/SSR) never see
 * each other's. The inline hooks are different: `inline.tsx` holds the
 * inline-object renderers, the wikilink renderer and the too-deep notice in
 * module variables, set and restored around each render (`withInlineObjects`,
 * `withWikilinkRenderer`, `withTooDeepNotice`). That is safe only because a
 * render is synchronous and never yields. With no map, `ctx.t()` answers the English key, so a
 * render without `strings` is byte-identical to before. `%{name}` slots are
 * filled after lookup, as in Elixir.
 */
export type ChromeStrings = Record<string, string>

/** An opt-in replacement for one registered core block. `renderDefault`
 * returns the canonical renderer's HTML for the same block. The callback
 * returns trusted host HTML and therefore owns escaping its author data. */
export type CoreBlockRenderer = (
  block: Block,
  ctx: RenderCtx,
  renderDefault: () => string,
) => string

/** Extra data-* or aria-* attributes for a rendered block's root element.
 * Names are validated and values are escaped by the renderer. */
export type BlockAttributes = (
  block: Block,
) => Record<string, string | number | boolean | null | undefined> | undefined

/** Per-render context threaded through every emitter. */
export interface RenderCtx {
  /** The selected surface, also used by nested blocks and renderDefault. */
  look?: 'default' | 'next-starter'
  /** The chrome word `english` in this render's language (English when absent). */
  t: (english: string, vars?: Record<string, string | number>) => string
  /** Opt-in block emitters for types the core registry does not ship (e.g.
   * `@portable-doc/react/field-blocks`), consulted after the core dispatch. */
  blocks?: Record<string, (block: never, ctx: RenderCtx) => string> | undefined
  /** Opt-in replacements for registered core types. Unlike `blocks`, this map
   * is consulted only when the core registry already owns the type. */
  blockOverrides?: Record<string, CoreBlockRenderer> | undefined
  /** Attributes appended to the first/root element emitted for each block. */
  blockAttributes?: BlockAttributes | undefined
  /** Forms seen so far in this render, so an id-less question's radio name
   * (`q-<form>-<index>`) differs between two forms on one page. */
  formSeq?: { n: number } | undefined
  /** Heading ids written so far in this render, present only with the
   * `headingIds` option; absent, headings carry no id. */
  headingIds?: Set<string> | undefined
  /** With the `idPrefix` option, the text written before every heading id. */
  headingIdPrefix?: string | undefined
  /** True with the `lazyImages` option: every `<img>` loads lazily. */
  lazyImages?: boolean | undefined
  /** With the `headingOffset` option, how many levels deeper each heading tag
   * is written (capped at h6); absent, headings keep their level. */
  headingOffset?: number | undefined
}

/** The attributes every `<img>` writer appends: `loading="lazy"` and
 * `decoding="async"` with the `lazyImages` option, else nothing. */
export function imgLoading(ctx: RenderCtx): string {
  return ctx.lazyImages ? ' loading="lazy" decoding="async"' : ''
}

/** Build the render context for `strings` (English when omitted or malformed). */
export function makeCtx(strings?: ChromeStrings | null): RenderCtx {
  const map = strings && typeof strings === 'object' ? strings : null
  return {
    t(english, vars) {
      const hit = map && typeof map[english] === 'string' ? map[english] : english
      if (!vars) return hit
      return Object.keys(vars).reduce((acc, k) => acc.split(`%{${k}}`).join(stringOf(vars[k])), hit)
    },
  }
}

/** The English context: what a render without `strings` uses. */
export const EN: RenderCtx = makeCtx()
