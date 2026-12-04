// SPDX-License-Identifier: Apache-2.0
// format --headings <n>: each doc's headings shifted so its highest one sits at level n, then any
// jump closed by lint --fix's own heading-jump repair. Ids, text and order never change.

import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { closeJumps, setLevel } from './lint-fix-core.js';

/**
 * Sets `doc`'s headings in place so its highest heading is at level `top` (a level past 6 stays 6)
 * and no heading jumps a level. Returns each heading whose level changed, { path, from, to }, in doc order.
 */
export function shiftHeadings(doc, top) {
  const heads = [];
  eachBlock(Array.isArray(doc?.blocks) ? doc.blocks : [], (b, path) => {
    if (isHeading(b)) heads.push({ b, path, from: levelOf(b) });
  });
  if (!heads.length) return [];
  let highest = 6;
  for (const h of heads) highest = h.from < highest ? h.from : highest;
  const by = top - highest;
  for (const h of heads) {
    const level = h.from + by > 6 ? 6 : h.from + by;
    if (level !== h.from) setLevel(h.b, level);
  }
  closeJumps(heads.map((h) => ({ b: h.b, path: h.path, level: levelOf(h.b) })));
  return heads.filter((h) => levelOf(h.b) !== h.from).map((h) => ({ path: h.path, from: h.from, to: levelOf(h.b) }));
}

/** The change lines format prints under a doc's name: one `  <path>: h<from> -> h<to>` a heading. */
export const headingLines = (changes) => changes.map((c) => `  ${c.path}: h${c.from} -> h${c.to}\n`).join('');
