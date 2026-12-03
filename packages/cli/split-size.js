// SPDX-License-Identifier: Apache-2.0
// `split --max-words`: the doc's sections grouped into parts under a word budget, a section over it
// alone cut at its subheadings. Words as stats --sections counts them. No file access.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';
import { stats } from './doc-stats.js';
import { parts } from './section-stats.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTopHeading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);
const named = (blocks) => (isTopHeading(blocks[0]) ? toPlainText([blocks[0]]).trim() : 'Introduction');

/**
 * `blocks` cut at `level` into pieces ({ blocks, words }) added to `out`; a piece over `max` words
 * is cut again at the shallowest of its own subheadings, and one with none is kept whole and added
 * to `over`. No spread into a call: a long doc decides the lengths.
 */
function pieces(blocks, level, max, out, over) {
  for (const p of parts(blocks, level)) {
    const words = stats(p.blocks).words;
    let sub = 7;
    for (const b of p.blocks.slice(1)) if (isTopHeading(b) && levelOf(b) < sub) sub = levelOf(b);
    if (words > max && sub < 7) pieces(p.blocks, sub, max, out, over);
    else {
      if (words > max) over.push({ heading: named(p.blocks), words });
      out.push({ blocks: p.blocks, words });
    }
  }
  return out;
}

/**
 * The doc's top-level blocks in parts of at most `max` words where its headings allow: consecutive
 * pieces grouped as long as the group stays under the budget. Returns { parts: [{ heading, blocks }],
 * over: [{ heading, words }] }, over naming each section kept whole above the budget.
 */
export function sizedParts(blocks, level, max) {
  const over = [];
  const groups = [];
  for (const p of pieces(blocks, level, max, [], over)) {
    const last = groups.at(-1);
    if (last && last.words + p.words <= max) {
      for (const b of p.blocks) last.blocks.push(b);
      last.words += p.words;
    } else groups.push({ blocks: p.blocks.slice(), words: p.words });
  }
  return { parts: groups.map((g) => ({ heading: isTopHeading(g.blocks[0]) ? g.blocks[0] : null, blocks: g.blocks })), over };
}
