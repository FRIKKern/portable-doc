// The playground's Links list: every link in a doc, the same list `portable-doc links` prints, each
// with the JSON pointer of its block so a click selects it in the editor. An address the renderer
// would not link (unsafe or empty) is marked.
import { links } from '../../packages/cli/links-core.js';
import { safeUrl } from '../../packages/text/util.js';
import { blocksOf } from './parse.js';

// Listed at most, as the Check list lists at most MAX_ERRORS; the rest are only counted.
export const MAX_LINKS = 1000;

/** The links in `doc` (a blocks array or { blocks }): { links: [{ href, text, path, unsafe }], more }. */
export function linksOf(doc) {
  // links() names a top block /blocks/<i>; a bare blocks array has it at /<i>.
  const root = Array.isArray(doc) ? '' : '/blocks';
  const all = links(blocksOf(doc)).map((link) => ({ ...link, path: root + link.path.slice('/blocks'.length), unsafe: safeUrl(link.href) === null }));
  return { links: all.slice(0, MAX_LINKS), more: Math.max(0, all.length - MAX_LINKS) };
}
