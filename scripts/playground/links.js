// The playground's Links: every link in a doc, the list `portable-doc links` prints (its links(),
// from the node-free blocks.js), each with the JSON pointer of its block, so a click selects it
// in the editor. An empty address, or one the renderers would not link, is marked.
import { links } from '../../packages/cli/blocks.js';
import { safeUrl } from '../../packages/text/util.js';
import { blocksOf } from './parse.js';

// Like the Check list, a long list stops here and counts the rest.
export const LINKS_SHOWN = 100;

/** The links in `doc` (a blocks array or { blocks }): { shown: [{ href, text, path, unsafe }], more }. */
export function linksOf(doc) {
  // links() writes /blocks/<i> paths; a bare blocks array has its blocks at /<i>.
  const bare = Array.isArray(doc);
  const all = links(blocksOf(doc));
  const shown = all.slice(0, LINKS_SHOWN).map((l) => ({ ...l, path: bare ? l.path.slice('/blocks'.length) : l.path, unsafe: safeUrl(l.href) === null }));
  return { shown, more: all.length - shown.length };
}
