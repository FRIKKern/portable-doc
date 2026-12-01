// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --sections`: words, reading time and blocks for each top-level section of a doc.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './commands/outline.js';
import { parts } from './commands/split.js';
import { stats } from './doc-stats.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTopHeading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/**
 * The doc's top-level blocks cut at each heading of the shallowest level present, blocks before
 * the first heading being the intro: [{ heading, path, words, minutes, blocks }], heading null
 * for the intro, path the JSON pointer of the part's first block.
 */
export function sectionStats(blocks) {
  let level = 7;
  for (const b of blocks) if (isTopHeading(b) && levelOf(b) < level) level = levelOf(b);
  let at = 0;
  return parts(blocks, level).map((p) => {
    const s = stats(p.blocks);
    const row = { heading: p.heading ? toPlainText([p.heading]).trim() : null, path: `/blocks/${at}`, words: s.words, minutes: s.minutes, blocks: s.blocks };
    at += p.blocks.length;
    return row;
  });
}
