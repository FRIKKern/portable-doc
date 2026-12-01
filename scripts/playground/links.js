// The playground's Links pane: each address in a doc with its words and the JSON pointer of its
// block, as `portable-doc links` lists them (the same links(), from the CLI's browser-safe part).
import { safeUrl } from '../../packages/text/util.js';
import { anchors } from '../../packages/cli/anchors.js';
import { eachBlock } from '../../packages/cli/block-walk.js';
import { links } from '../../packages/cli/link-list.js';
import { headingsOf } from './outline.js';
import { blocksOf } from './parse.js';

/** How many links the pane lists; past it, like the Check list, it only counts the rest. */
export const MAX_LINKS = 1000;

const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

// The names a #link can reach, as `links --check` reads them: heading anchors and non-blank block ids.
function targetsOf(doc) {
  const names = new Set(anchors(headingsOf(doc)));
  eachBlock(blocksOf(doc), (b) => typeof b.id === 'string' && b.id.trim() !== '' && names.add(b.id));
  return names;
}

/**
 * The links in `doc` (a blocks array or { blocks }): { list: [{ href, text, path, unsafe, dead }], more },
 * list capped at `cap`, more the count past it. unsafe: an empty address, or one the renderers
 * refuse to link (safeUrl). dead: a #name no heading anchor or block id in the doc answers to.
 * Paths point into the doc as written: /blocks/0, or /0 for a bare array.
 */
export function linksOf(doc, cap = MAX_LINKS) {
  const all = links(blocksOf(doc));
  const root = Array.isArray(doc) ? '' : '/blocks';
  const names = all.some((l) => l.href.length > 1 && l.href.startsWith('#')) ? targetsOf(doc) : null;
  const dead = (href) => names !== null && href.length > 1 && href.startsWith('#') && !names.has(decoded(href.slice(1)));
  const list = all.slice(0, cap).map((l) => ({ ...l, path: root + l.path.slice('/blocks'.length), unsafe: safeUrl(l.href) === null, dead: dead(l.href) }));
  return { list, more: all.length - list.length };
}
