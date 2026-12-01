// SPDX-License-Identifier: Apache-2.0
// The writers' `section` option: one top-level heading and the blocks under it, cut as the React
// renderer's section option and the MCP section tool cut it (packages/mcp/section.js). The key is a heading's id,
// else its anchor with or without a leading # (#install, as a page link writes it), else /blocks/<n>.

import { anchor } from './heading-anchors.js';
import { isMap } from './util.js';

const isHeading = (b) => isMap(b) && typeof b.type === 'string' && /^(heading|h[1-6])$/.test(b.type);

/** h1..h6 by name, else a whole number or digit string 1 to 6, else 2: the CLI's levelOf. */
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

/**
 * The top-level heading whose id is `key`, else whose anchor (its slug, -2, -3 for a repeat, counted over
 * the top-level headings; `textOf` gives a heading's text) is `key` less a leading #, else the top-level
 * heading /blocks/<n> points at, and each block after it up to the next heading of the same or a higher
 * level, with the index it starts at; { from: 0, blocks: [] } when no top-level heading has it.
 */
export function sectionOf(blocks, key, textOf) {
  let from = blocks.findIndex((b) => isHeading(b) && b.id === key);
  if (from === -1) {
    const seen = new Set();
    const bare = key.replace(/^#/, '');
    from = blocks.findIndex((b) => isHeading(b) && anchor(seen, b.id, textOf(b)) === bare);
  }
  if (from === -1) {
    const n = /^\/blocks\/(0|[1-9][0-9]*)$/.exec(key);
    if (n && isHeading(blocks[Number(n[1])])) from = Number(n[1]);
  }
  if (from === -1) return { from: 0, blocks: [] };
  const level = levelOf(blocks[from]);
  const to = blocks.findIndex((b, i) => i > from && isHeading(b) && levelOf(b) <= level);
  return { from, blocks: blocks.slice(from, to === -1 ? blocks.length : to) };
}
