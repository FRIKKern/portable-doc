// SPDX-License-Identifier: Apache-2.0
// A heading found by its page anchor, such as #install, as render --heading-ids and outline --markdown link it.

import { anchors } from './anchors.js';
import { eachBlock, outline } from './commands/outline.js';

const bare = (key) => key.replace(/^#/, '');

/** Each heading's anchor under `blocks` with its leading '#', for naming the nearest one on a miss. */
export const anchorKeys = (blocks) => anchors(outline(blocks)).map((a) => `#${a}`);

/** The heading under `blocks` whose anchor is `key` ('#' optional): { block, path }, else undefined. */
export function byAnchor(blocks, key) {
  const heads = outline(blocks);
  const at = anchors(heads).indexOf(bare(key));
  if (at < 0) return undefined;
  let hit;
  eachBlock(blocks, (block, path) => {
    if (!hit && path === heads[at].path) hit = { block, path };
  });
  return hit;
}
