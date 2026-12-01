// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// The `resolveUrl` option: a host function that rewrites each link and media
// address before `safeUrl` checks and writes it.

/** Rewrites one address a doc holds (`./setup.json#install` → `/docs/setup#install`). */
export type UrlResolver = (href: string) => string

let urlResolver: UrlResolver | undefined

/** The address the resolver gives for `href`, or `href` itself: without a
 * resolver, for a non-string or a `#anchor`, and when the resolver throws or
 * returns a non-string. */
export function resolveHref(href: unknown): unknown {
  if (!urlResolver || typeof href !== 'string' || /^[\x00-\x20]*#/.test(href)) return href
  try {
    const out: unknown = urlResolver(href)
    return typeof out === 'string' ? out : href
  } catch {
    return href
  }
}

/** Run `fn` with `resolver` rewriting each address, then restore. */
export function withUrlResolver<T>(resolver: unknown, fn: () => T): T {
  const prev = urlResolver
  urlResolver = typeof resolver === 'function' ? (resolver as UrlResolver) : undefined
  try {
    return fn()
  } finally {
    urlResolver = prev
  }
}
