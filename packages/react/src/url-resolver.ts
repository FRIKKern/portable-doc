// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Barkpark contributors
//
// The `resolveUrl` option: a host function that rewrites each link and media
// address before `safeUrl` checks it, held for one synchronous render the way
// `withExternalLinks` holds its mode. `#anchors` are never passed.

let resolver: ((href: string) => string) | undefined

/** `href` as the current resolver rewrites it. Without one, for a non-string, a
 * blank or an `#anchor`, or when the resolver throws or returns a non-string,
 * `href` as written. */
export function resolveHref(href: unknown): unknown {
  if (!resolver || typeof href !== 'string' || /^[\x00-\x20]*(#|$)/.test(href)) return href
  try {
    const out: unknown = resolver(href)
    return typeof out === 'string' ? out : href
  } catch {
    return href
  }
}

/** Run `fn` with `resolve` rewriting each address, then restore. */
export function withUrlResolver<T>(resolve: unknown, fn: () => T): T {
  const prev = resolver
  resolver = typeof resolve === 'function' ? (resolve as (href: string) => string) : undefined
  try {
    return fn()
  } finally {
    resolver = prev
  }
}
