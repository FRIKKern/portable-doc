// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// resolveUrl: a host's function that rewrites each link and media address before
// safeUrl checks and writes it, e.g. `./setup.json#install` → `/docs/setup#install`.

/** Rewrites one address the doc holds; its answer still goes through safeUrl. */
export type UrlResolver = (href: string) => string

let resolver: ((href: string) => unknown) | undefined

/** The address the resolver gives for `href`. A `#anchor`, no resolver, a resolver
 * that throws or one that returns a non-string keeps `href` as written. */
export function resolveUrl(href: unknown): unknown {
  if (!resolver || typeof href !== 'string' || /^[\x00-\x20]*#/.test(href)) return href
  try {
    const out = resolver(href)
    return typeof out === 'string' ? out : href
  } catch {
    return href
  }
}

/** Run `fn` with `next` as the resolver (ignored unless a function), then restore. */
export function withUrlResolver<T>(next: unknown, fn: () => T): T {
  const prev = resolver
  resolver = typeof next === 'function' ? (next as (href: string) => unknown) : undefined
  try {
    return fn()
  } finally {
    resolver = prev
  }
}
