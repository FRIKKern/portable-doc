// The playground's Links list: every address in a doc, as `portable-doc links` lists them (the
// same pure code), each with the JSON pointer of its block so a click selects it in the editor.
import { MAX_ERRORS } from '@portable-doc/validate';
import { links } from '../../packages/cli/link-list.js';
import { safeUrl } from '../../packages/text/util.js';
import { blocksOf } from './parse.js';

// As many as the Check list shows; the rest are only counted.
const LISTED = MAX_ERRORS;

/**
 * The links in `doc` (a blocks array or { blocks }): { links: [{ href, text, path, flag }], more }.
 * flag is 'empty' for a blank address, 'unsafe' for one the renderers refuse, else null.
 */
export function linksOf(doc) {
  // links() names top blocks /blocks/i; a bare blocks array has them at /i.
  const bare = Array.isArray(doc);
  const all = links(blocksOf(doc)).map(({ href, text, path }) => ({
    href,
    text,
    path: bare ? path.replace(/^\/blocks/, '') : path,
    flag: href.trim() === '' ? 'empty' : safeUrl(href) === null ? 'unsafe' : null,
  }));
  return { links: all.slice(0, LISTED), more: Math.max(0, all.length - LISTED) };
}
