// SPDX-License-Identifier: Apache-2.0
// A paper-links block's refs as every writer reads them: the React renderer's reader (react
// blocks/core.ts paperLinkRef), one module the text writers and the email writer share.

import { asList, isMap, nonblank } from './util.js';

// A ref that names a doc beside this one by its path, as a link does: ./guide.json, ../a.json#part.
export const DOC_REF = /^\.\.?\//;
// A ref that is an address of its own: https:, mailto:, javascript: (safeUrl refuses that one).
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** Where a ref's slug leads: its own path or address, else the paper of that slug (/papers/<slug>). */
export const refAddress = (slug) => (DOC_REF.test(slug) || SCHEME.test(slug) ? slug : `/papers/${slug}`);

// Text without its trailing dots: one pass back from the end, so a long run of dots before
// another character costs its length once, not its length squared as /\.+$/ did.
function withoutEndDots(s) {
  let end = s.length;
  while (end > 0 && s[end - 1] === '.') end--;
  return s.slice(0, end);
}

// A reason that says what the description says is written once (react normalizedCopy).
const same = (a, b) => withoutEndDots(a).toLowerCase() === withoutEndDots(b).toLowerCase();

/**
 * Each ref of `b` with a slug: { slug, href, title, description, reason }. A live title or description
 * in `_paper_links` comes first; a reason that only repeats the description is ''.
 */
export function paperLinkRefs(b) {
  const resolved = isMap(b._paper_links) ? b._paper_links : {};
  const reasons = isMap(b.reasons) ? b.reasons : {};
  return asList(b.refs)
    .map((raw) => (typeof raw === 'string' ? { slug: raw } : isMap(raw) ? raw : null))
    .filter((ref) => ref && nonblank(ref.slug) !== '')
    .map((ref) => {
      const slug = nonblank(ref.slug);
      const live = Object.hasOwn(resolved, slug) && isMap(resolved[slug]) ? resolved[slug] : {};
      const description = nonblank(live.description) || nonblank(ref.description);
      const reason = nonblank(ref.reason) || (Object.hasOwn(reasons, slug) ? nonblank(reasons[slug]) : '');
      return { slug, href: refAddress(slug), title: nonblank(live.title) || nonblank(ref.title) || slug, description, reason: reason && !same(reason, description) ? reason : '' };
    });
}

/** The block's title, or the renderer's own when it has none. */
export const paperLinksTitle = (b) => nonblank(b.title) || 'Explore the work';
