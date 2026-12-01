// SPDX-License-Identifier: Apache-2.0
// A doc's counts for `portable-doc stats` and the playground's Check pane: blocks by type,
// words, headings, links, images and reading time. No Node here, so the browser bundle can import it.

import { toPlainText } from '@portable-doc/text';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock, isHeading } from './blocks.js';

const WORDS_A_MINUTE = 230;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLinkMark = (m) => m === 'link' || (isMap(m) && m.type === 'link');

/** A text leaf's link address ('' for a bare link mark), or null when no mark links it. */
export function markHref(n) {
  const m = Array.isArray(n.marks) ? n.marks.find(isLinkMark) : undefined;
  if (m === undefined) return null;
  const href = isMap(m) ? ((isMap(m.attrs) ? m.attrs.href : undefined) ?? m.href) : '';
  return typeof href === 'string' ? href : '';
}

/**
 * The links under `value`: each link node, and each run of neighbouring text leaves under one
 * link mark (one link, as the renderers draw it); a mark inside a link node adds none.
 */
function countLinks(value, inLink = false, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return 0;
  if (Array.isArray(value)) {
    let n = 0;
    let previous = null;
    for (const x of value) {
      const href = isMap(x) && !inLink ? markHref(x) : null;
      if (href !== null && href !== previous) n++;
      previous = href;
      n += countLinks(x, inLink, depth + 1);
    }
    return n;
  }
  if (!isMap(value)) return 0;
  const link = value.type === 'link';
  let n = link && !inLink ? 1 : 0;
  for (const [k, v] of Object.entries(value)) if (k !== 'marks') n += countLinks(v, inLink || link, depth + 1);
  return n;
}

/** Words in `text`: runs between spaces that hold a letter or a digit, so a bullet or a dash is none. */
const wordCount = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

export const minutes = (words) => Math.ceil(words / WORDS_A_MINUTE);
export const byName = (types) => Object.fromEntries(Object.entries(types).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** A doc's counts: { blocks, types, words, headings, links, images, minutes }; types sorted by name. */
export function stats(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const types = Object.create(null); // no prototype: a block type may be named __proto__
  let count = 0;
  let headings = 0;
  let images = 0;
  eachBlock(blocks, (b) => {
    count++;
    types[b.type] = (Object.hasOwn(types, b.type) ? types[b.type] : 0) + 1;
    if (isHeading(b)) headings++;
    if (b.type === 'image') images++;
  });
  const words = wordCount(toPlainText(blocks));
  return { blocks: count, types: byName(types), words, headings, links: countLinks(blocks), images, minutes: minutes(words) };
}
