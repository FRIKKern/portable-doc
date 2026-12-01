// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// The `resolveUrl` option: a host function that rewrites each link and media
// address before `safeUrl` checks it, set for one render as `withExternalLinks` is.

/** Rewrites one address the doc holds (`./setup.json#install` → `/docs/setup#install`). */
export type UrlResolver = (href: string) => unknown

let urlResolver: UrlResolver | undefined

/** The address to check: the resolver's answer when it gives a string, else `href`
 * as written. `#anchors` are never passed; a resolver that throws keeps `href`. */
export function resolveAddress(href: string): string {
  if (!urlResolver || href.startsWith('#')) return href
  try {
    const out = urlResolver(href)
    return typeof out === 'string' ? out : href
  } catch {
    return href
  }
}

/** Run `fn` with `resolver` rewriting addresses (a non-function: none), then restore. */
export function withUrlResolver<T>(resolver: unknown, fn: () => T): T {
  const prev = urlResolver
  urlResolver = typeof resolver === 'function' ? (resolver as UrlResolver) : undefined
  try {
    return fn()
  } finally {
    urlResolver = prev
  }
}
