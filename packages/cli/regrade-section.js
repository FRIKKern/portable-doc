// SPDX-License-Identifier: Apache-2.0
// Promote or demote a section: a top-level heading and every heading in its section (as the section
// tool cuts it) one level up or down, ids and other fields kept. Shared by the language server's
// Promote section and Demote section actions (lsp-promote-heading.js) and the playground's Outline;
// browser-safe, no node: import.

import { validate } from '@portable-doc/validate';
import { isHeading, levelOf } from './block-walk.js';
import { lint } from './lint-core.js';
import { locate } from './move-section-core.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const isTop = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);
// A heading at level n: h1–h6 by name keep naming it, any other keeps its type and gets a level.
const regraded = (b, n) => (/^h[1-6]$/.test(b.type) ? { ...b, type: `h${n}` } : { ...b, level: n });
// The block paths lint's heading-jump rule flags in `blocks`.
const jumps = (blocks) => new Set(lint(blocks).flatMap((p) => (p.rule === 'heading-jump' ? [p.path] : [])));

/**
 * `doc` (a blocks array or { blocks }) with the top-level heading at index `at` and every heading in its
 * section moved `step` levels (-1 promotes, 1 demotes): { doc, indexes }, a copy and the indexes of the
 * blocks that changed. null when no heading sits there, a level would leave 1 to 6, the copy would not
 * validate or lint's heading-jump rule would find a jump the doc did not have before.
 */
export function regradeSection(doc, at, step) {
  const blocks = blocksOf(doc);
  if (!Array.isArray(blocks) || !isTop(blocks[at])) return null;
  const found = locate(blocks, `/blocks/${at}`);
  if (found.from === undefined) return null;
  const indexes = blocks.flatMap((b, i) => (i >= found.from && i < found.to && isTop(b) ? [i] : []));
  if (!indexes.every((i) => levelOf(blocks[i]) + step >= 1 && levelOf(blocks[i]) + step <= 6)) return null;
  const copy = structuredClone(doc);
  const list = blocksOf(copy);
  for (const i of indexes) list[i] = regraded(list[i], levelOf(list[i]) + step);
  if (!validate(copy).ok) return null;
  const before = jumps(blocks);
  if ([...jumps(list)].some((p) => !before.has(p))) return null;
  return { doc: copy, indexes };
}
