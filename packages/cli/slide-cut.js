// SPDX-License-Identifier: Apache-2.0
// Where a doc's slides start, for the HTML deck (slides.js) and the PowerPoint deck (pptx.js) alike: each
// heading at the slide level or higher (the doc's top heading level unless `level` is given) starts a
// slide holding it and the blocks after it, up to the next; the blocks before the first make a title slide.

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const isHeading = (b) => typeof b?.type === 'string' && /^(heading|h[1-6])$/.test(b.type);
// The section option's levelOf: h1..h6 by name, else a whole number 1 to 6, else 2.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

/** The doc cut into slides: `before`, the blocks before the first slide's heading, and `sections`, each slide's blocks, its heading first. */
export function slideCut(doc, level) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  let top = level ?? 6;
  if (level == null) for (const i of heads) top = Math.min(top, levelOf(blocks[i]));
  const starts = heads.filter((i) => levelOf(blocks[i]) <= top);
  const sections = starts.map((i, k) => blocks.slice(i, k + 1 < starts.length ? starts[k + 1] : blocks.length));
  return { before: blocks.slice(0, starts.length ? starts[0] : blocks.length), sections };
}
