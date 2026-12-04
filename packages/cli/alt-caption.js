// SPDX-License-Identifier: Apache-2.0
// Alt text from a caption: images --fill-alt and lint --fix's image-alt fix. An image with no alt
// takes its own caption, or the caption of the figure that holds it, with a leading "Figure 3:" or
// "Fig. 3." label taken off; nothing else is read, so no alt is made up. Nothing Node-only, so the
// playground's lint fix runs it too.

import { eachBlock } from './block-walk.js';
import { MAX_ALT, isFileName } from './lint-core.js';

const LABEL = /^(?:figure|fig\.?)\s*\d+[a-z]?\s*[:.\-–—]\s*/i;
const MIN_ALT = 3;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blank = (v) => typeof v !== 'string' || v.trim() === '';

/** The alt a caption gives: its words with a leading figure label off, or null when 3 to 150 characters do not remain or they are a file name. */
export function captionAlt(caption) {
  if (typeof caption !== 'string') return null;
  const alt = caption.trim().replace(LABEL, '').trim();
  return alt.length >= MIN_ALT && alt.length <= MAX_ALT && !isFileName(alt) ? alt : null;
}

/**
 * Each image block under `blocks` with no alt (the images image-alt flags): one its own caption or its
 * figure's gives alt to gets it, in place, and is in `filled` as { path, alt }; the rest are in
 * `missing` as { path, src }.
 */
export function fillAlts(blocks) {
  const held = new Map();
  const filled = [];
  const missing = [];
  eachBlock(blocks, (b, path) => {
    if (b.type === 'figure' && isMap(b.child)) held.set(b.child, b.caption);
    if (b.type !== 'image' || !blank(b.alt)) return;
    const alt = captionAlt(b.caption) ?? captionAlt(held.get(b));
    if (alt === null) return void missing.push({ path, src: typeof b.src === 'string' ? b.src : '' });
    b.alt = alt;
    filled.push({ path, alt });
  });
  return { filled, missing };
}
