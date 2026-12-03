// SPDX-License-Identifier: Apache-2.0
// `format --headings <n>`: each heading of a doc shifted so its highest one sits at level n (none
// past h6), then the jumps left closed by lint --fix's own heading-jump fix. Ids and order stay.

import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { RULES } from './lint-core.js';
import { fixDoc, setLevel } from './lint-fix-core.js';

// Every lint fix but heading-jump is left out: this moves levels and nothing else.
const ONLY_JUMPS = new Set(RULES.filter((rule) => rule !== 'heading-jump'));

/** Shifts `doc`'s headings in place: [{ path, from, to }] for each heading whose level changed. */
export function shiftHeadings(doc, top) {
  if (typeof doc !== 'object' || doc === null || !Array.isArray(doc.blocks)) return [];
  const heads = [];
  eachBlock(doc.blocks, (b, path) => void (isHeading(b) && heads.push({ b, path, from: levelOf(b) })));
  if (!heads.length) return [];
  let highest = 6;
  for (const h of heads) highest = Math.min(highest, h.from);
  const by = top - highest;
  for (const h of heads) {
    const to = Math.min(6, h.from + by);
    if (to !== levelOf(h.b)) setLevel(h.b, to);
  }
  fixDoc(doc.blocks, ONLY_JUMPS);
  return heads.map((h) => ({ path: h.path, from: h.from, to: levelOf(h.b) })).filter((h) => h.from !== h.to);
}

/** The lines format prints under a doc whose headings moved. */
export const shiftLines = (moved) => moved.map((h) => `  ${h.path}: h${h.from} -> h${h.to}\n`).join('');
