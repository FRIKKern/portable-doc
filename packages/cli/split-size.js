// SPDX-License-Identifier: Apache-2.0
// `portable-doc split --max-words`: the doc's sections grouped into parts under a word budget, an
// oversized section cut at its subheadings, words counted as `stats --sections` counts them.

import { toPlainText } from '@portable-doc/text';
import { levelOf } from './block-walk.js';
import { stats } from './doc-stats.js';
import { isTopHeading, parts } from './section-stats.js';

const words = (blocks) => stats(blocks).words;

/** `part` ({ heading, blocks }) into `out` as pieces within `budget`, cut at its next heading level; a piece with no heading to cut at is kept whole, marked over. */
function pieces(part, budget, out) {
  const size = words(part.blocks);
  const body = part.heading ? part.blocks.slice(1) : part.blocks;
  let level = 7;
  for (const b of body) if (isTopHeading(b) && levelOf(b) < level) level = levelOf(b);
  if (size <= budget || level === 7) return void out.push({ heading: part.heading, blocks: part.blocks, words: size, over: size > budget });
  const cut = parts(body, level);
  // Blocks before the first subheading stay with the section's own heading.
  if (!cut[0].heading) cut[0] = { heading: part.heading, blocks: part.heading ? [part.heading].concat(cut[0].blocks) : cut[0].blocks };
  else if (part.heading) cut.unshift({ heading: part.heading, blocks: [part.heading] });
  for (const p of cut) pieces(p, budget, out);
}

/**
 * `blocks` cut at each heading of `level`, then grouped into parts of consecutive sections as large
 * as fit within `budget` words: { parts: [{ heading, blocks, words }], over: [{ heading, words }] },
 * `over` each section kept whole over the budget, as it has no subheading to cut at. Blocks before
 * the first heading stay a part of their own, as without a budget.
 */
export function sizedParts(blocks, level, budget) {
  const all = [];
  for (const p of parts(blocks, level)) pieces(p, budget, all);
  const out = [];
  for (const u of all) {
    const last = out.at(-1);
    const joined = last && last.heading && u.heading && !u.over ? last.blocks.concat(u.blocks) : null;
    const size = joined ? words(joined) : 0;
    if (joined && size <= budget) Object.assign(last, { blocks: joined, words: size });
    else out.push({ heading: u.heading, blocks: u.blocks, words: u.words });
  }
  const over = all.filter((u) => u.over).map((u) => ({ heading: u.heading ? toPlainText([u.heading]).trim() : null, words: u.words }));
  return { parts: out, over };
}
