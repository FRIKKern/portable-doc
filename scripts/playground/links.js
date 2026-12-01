// The playground's Links pane: each address in a doc with its words and the JSON pointer of its
// block, as `portable-doc links` lists them (the same links(), from the CLI's browser-safe part).
import { safeUrl } from '../../packages/text/util.js';
import { links } from '../../packages/cli/link-list.js';
import { blocksOf } from './parse.js';

/** How many links the pane lists; past it, like the Check list, it only counts the rest. */
export const MAX_LINKS = 1000;

/**
 * The links in `doc` (a blocks array or { blocks }): { list: [{ href, text, path, unsafe }], more },
 * list capped at `cap`, more the count past it. unsafe: an empty address, or one the renderers
 * refuse to link (safeUrl). Paths point into the doc as written: /blocks/0, or /0 for a bare array.
 */
export function linksOf(doc, cap = MAX_LINKS) {
  const all = links(blocksOf(doc));
  const root = Array.isArray(doc) ? '' : '/blocks';
  const list = all.slice(0, cap).map((l) => ({ ...l, path: root + l.path.slice('/blocks'.length), unsafe: safeUrl(l.href) === null }));
  return { list, more: all.length - list.length };
}
