// SPDX-License-Identifier: Apache-2.0
// A doc's toc block from its own headings, as `portable-doc toc` writes it. No files and no Node APIs, so
// the playground's Contents button builds and refreshes the block with these same functions.

import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { outline } from './doc-anchors.js';

/** The toc items for `blocks`: every heading, nested ones too, as { text, level, anchor }. */
export function tocItems(blocks) {
  const headings = outline(blocks);
  const ids = anchors(headings);
  return headings.map((h, i) => ({ text: h.text, level: h.level, anchor: ids[i] }));
}

/** The first toc block under `blocks`, nested ones too, and its path: { block, path }, or null. */
export function findToc(blocks) {
  let found = null;
  eachBlock(blocks, (b, path) => {
    if (!found && b.type === 'toc') found = { block: b, path };
  });
  return found;
}

const put = (block, field, value) => Object.defineProperty(block, field, { value, enumerable: true, writable: true, configurable: true });

/**
 * Write the toc into `blocks` in place: the first toc block's items (and depth, numbered when
 * given), or a new toc block after the first top-level heading, or at the top. Returns
 * { path, changed }.
 */
export function writeToc(blocks, { depth, numbered } = {}) {
  const items = tocItems(blocks);
  const found = findToc(blocks);
  if (!found) {
    const block = { type: 'toc' };
    if (depth !== undefined) block.depth = depth;
    if (numbered) block.numbered = true;
    block.items = items;
    let at = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b && typeof b === 'object' && (b.type === 'heading' || /^h[1-6]$/.test(b.type))) {
        at = i + 1;
        break;
      }
    }
    blocks.splice(at, 0, block);
    return { path: `/blocks/${at}`, changed: true };
  }
  const { block } = found;
  const before = JSON.stringify([block.items, block.depth, block.numbered]);
  put(block, 'items', items);
  if (depth !== undefined) put(block, 'depth', depth);
  if (numbered) put(block, 'numbered', true);
  return { path: found.path, changed: JSON.stringify([block.items, block.depth, block.numbered]) !== before };
}
