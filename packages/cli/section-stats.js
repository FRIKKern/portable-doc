// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --sections`: words, reading time and blocks for each top-level section of a doc.
// No file or process access, so the playground can bundle it as doc-stats.js is.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';
import { stats } from './doc-stats.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isTopHeading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/** The doc's top-level blocks in parts, cut at each heading of `level`: [{ heading, blocks }], heading null for the intro. */
export function parts(blocks, level) {
  const out = [];
  for (const b of blocks) {
    if (isTopHeading(b) && levelOf(b) === level) out.push({ heading: b, blocks: [b] });
    else if (out.length) out.at(-1).blocks.push(b);
    else out.push({ heading: null, blocks: [b] });
  }
  return out;
}

/**
 * The doc's top-level blocks cut at each heading of the shallowest level present, blocks before
 * the first heading being the intro: [{ heading, path, words, minutes, blocks }], heading null
 * for the intro, path the JSON pointer of the part's first block. `more(partBlocks, at)`, when
 * given, adds its fields to each row, `at` the index of the part's first block.
 */
export function sectionStats(blocks, more) {
  let level = 7;
  for (const b of blocks) if (isTopHeading(b) && levelOf(b) < level) level = levelOf(b);
  let at = 0;
  return parts(blocks, level).map((p) => {
    const s = stats(p.blocks);
    const row = { heading: p.heading ? toPlainText([p.heading]).trim() : null, path: `/blocks/${at}`, words: s.words, minutes: s.minutes, blocks: s.blocks, ...(more ? more(p.blocks, at) : {}) };
    at += p.blocks.length;
    return row;
  });
}
