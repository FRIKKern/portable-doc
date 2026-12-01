// The playground's Links pane: every link in a doc with its words, href and the JSON pointer of its
// block, the same list `portable-doc links` prints (its pure links() is imported, not copied).
import { links } from '../../packages/cli/walk.js';
import { blocksOf } from './parse.js';

// How many links the pane lists; the rest are only counted, as the Check list does past its cap.
export const LINKS_SHOWN = 200;

/** `doc` (a blocks array or { blocks }): { links: [{ href, text, path }], more }, each path a pointer into the doc's own JSON. */
export function linksOf(doc) {
  const all = links(blocksOf(doc));
  // links() writes /blocks/<i>; a bare blocks array has its blocks at /<i>.
  const listed = all.slice(0, LINKS_SHOWN).map((link) => (Array.isArray(doc) ? { ...link, path: link.path.slice('/blocks'.length) } : link));
  return { links: listed, more: all.length - listed.length };
}
