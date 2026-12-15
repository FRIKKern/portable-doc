// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// The `lang` and `dir` a `<PortableDoc>` writes on its surface root,
// so a screen reader picks the doc's voice and a right-to-left doc runs right.

// Keep the two stylesheets independent, even when both are loaded on one page.
export function surfaceClass(look: unknown, className?: string): string {
  const root = look === 'next-starter' ? 'bp-next-starter' : 'bp-paper-surface'
  return className ? `${root} ${className}` : root
}

export type Dir = 'ltr' | 'rtl' | 'auto'

// A BCP 47 shape: a 2-8 letter primary subtag, then 1-8 letter/digit subtags.
const LANG_TAG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/
const DIRS: ReadonlySet<unknown> = new Set(['ltr', 'rtl', 'auto'])

function metaOf(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const meta = (value as { meta?: unknown }).meta
  return meta && typeof meta === 'object' && !Array.isArray(meta)
    ? (meta as Record<string, unknown>)
    : undefined
}

/**
 * The root's `lang` and `dir`: each from its prop when given, else from the
 * doc's `meta`. A `lang` that is not a language tag, or a `dir` other than
 * `ltr`, `rtl` or `auto`, is left out.
 */
export function rootAttrs(
  value: unknown,
  props: { lang?: string | undefined; dir?: string | undefined },
): { lang?: string; dir?: Dir } {
  const meta = metaOf(value)
  const lang = props.lang !== undefined ? props.lang : meta?.['lang']
  const dir = props.dir !== undefined ? props.dir : meta?.['dir']
  const out: { lang?: string; dir?: Dir } = {}
  if (typeof lang === 'string' && LANG_TAG.test(lang)) out.lang = lang
  if (DIRS.has(dir)) out.dir = dir as Dir
  return out
}
