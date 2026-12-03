// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --sections`: words, reading time and blocks for each top-level section of a doc.
// No file or process access, so the playground can bundle it as doc-stats.js is.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';
import { stats } from './doc-stats.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTopHeading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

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

/** The blocks of section `p` cut at the shallowest heading deeper than `level` inside it, its lead blocks kept with its heading: { level, cut }, or null with none. */
function subParts(p, level) {
  let deeper = 7;
  for (const b of p.blocks.slice(p.heading ? 1 : 0)) if (isTopHeading(b) && levelOf(b) > level && levelOf(b) < deeper) deeper = levelOf(b);
  if (deeper === 7) return null;
  const cut = parts(p.blocks, deeper);
  if (p.heading) cut[0].heading = p.heading;
  return { level: deeper, cut };
}

/**
 * The doc's top-level blocks cut at each heading of `level`, then grouped into parts as large as
 * `fits(words)` allows, words counted as stats --sections counts them: consecutive sections share a
 * part while they fit, a section that alone does not fit is cut at its subheadings first, and one with
 * none is kept whole and named in `over`. Gives { cut: [{ heading, blocks, words }], over: [{ heading, words }] },
 * heading null for a part of intro blocks only.
 */
export function sizedParts(blocks, level, fits) {
  const over = [];
  const units = (p, at) => {
    const words = stats(p.blocks).words;
    if (fits(words)) return [{ ...p, words }];
    const sub = subParts(p, at);
    if (sub) return sub.cut.flatMap((s) => units(s, sub.level));
    over.push({ heading: p.heading ? toPlainText([p.heading]).trim() : null, words });
    return [{ ...p, words }];
  };
  const cut = [];
  for (const u of parts(blocks, level).flatMap((p) => units(p, level))) {
    const last = cut.at(-1);
    const both = last ? last.blocks.concat(u.blocks) : null;
    const words = both ? stats(both).words : 0;
    if (last && fits(words)) {
      last.blocks = both;
      last.words = words;
      last.heading ??= u.heading;
    } else cut.push({ heading: u.heading, blocks: u.blocks.slice(), words: u.words });
  }
  return { cut, over };
}
