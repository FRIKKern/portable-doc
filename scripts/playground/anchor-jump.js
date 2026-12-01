// In-doc links in the playground render: the render writes heading ids with a prefix
// (headingIds, idPrefix), so a doc's `#install` link lands on `<prefix>install`.

/** The prefix the playground render writes before every heading id, so none clash with the page's own. */
export const ID_PREFIX = 'pgdoc-';

/**
 * The element id a render link `href` should scroll to, or null when it is not a plain
 * `#name`: an address elsewhere, a bare `#`, or a `#doc=` / `#example=` share link.
 */
export function targetIdOf(href, prefix = ID_PREFIX) {
  const match = /^#([^=\s]+)$/.exec(typeof href === 'string' ? href : '');
  if (!match) return null;
  try {
    return `${prefix}${decodeURIComponent(match[1])}`;
  } catch {
    return null;
  }
}
