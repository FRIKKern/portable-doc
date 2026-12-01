// The get tool: one block, nested ones too, by its JSON pointer, its id, or a heading's page anchor.
import { anchors } from '../cli/anchors.js';
import { getBlock } from '../cli/commands/get.js';
import { outline } from '../cli/commands/outline.js';

/**
 * The block `key` names as portable-doc get finds it (a block path, else a block id), else the heading whose
 * page anchor is `key`, with or without the #, as render with headingIds writes it: { block, path } or { near }.
 */
export function getByKey(blocks, key) {
  const got = getBlock(blocks, key);
  if (got.block || key.startsWith('/')) return got;
  const heads = outline(blocks);
  const at = anchors(heads).indexOf(key.replace(/^#/, ''));
  return at === -1 ? got : getBlock(blocks, heads[at].path);
}
