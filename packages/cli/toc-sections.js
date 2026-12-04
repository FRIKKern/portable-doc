// SPDX-License-Identifier: Apache-2.0
// toc --sections: an "In this section" contents under each top-level heading with enough subsections.
// A section contents is a top-level toc block with scope "section"; it belongs to the top-level heading
// it sits under, so renaming that heading moves its heading and id along rather than orphaning it.

import { anchors } from './anchors.js';
import { outline } from './doc-anchors.js';

/** Subsections a top-level heading needs, at the next level, before toc --sections gives it a contents. */
export const MIN_SUBSECTIONS = 3;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const TOP = /^\/blocks\/(\d+)$/;
const put = (block, field, value) => Object.defineProperty(block, field, { value, enumerable: true, writable: true, configurable: true });

/** A section contents: a toc block marked scope "section". */
export const isSectionToc = (b) => isMap(b) && b.type === 'toc' && b.scope === 'section';

/** Each top-level heading of the shallowest top-level heading level, below a lone title: { at, anchor, items }, items its next-level subsections. */
function sectionsOf(blocks) {
  const heads = outline(blocks);
  const ids = anchors(heads);
  let level = 7;
  for (const h of heads) if (TOP.test(h.path) && h.level < level) level = h.level;
  // A lone heading at that level is the doc's title: its sections are the next level down.
  if (heads.filter((h) => TOP.test(h.path) && h.level === level).length === 1) level += 1;
  const out = [];
  heads.forEach((h, i) => {
    const top = TOP.exec(h.path);
    if (top && h.level === level) out.push({ at: Number(top[1]), anchor: ids[i], items: [] });
    else if (out.length && h.level === level + 1) out.at(-1).items.push({ text: h.text, level: h.level, anchor: ids[i] });
  });
  return out;
}

/**
 * Bring the section contents of `blocks` in step, in place. With `min`, each top-level heading with at least
 * `min` subsections has one and the others have none; without, only the ones there are refreshed. Each
 * section keeps one; a section contents above every top-level heading is removed. Returns { path, changed },
 * path the first block changed (null when none).
 */
export function syncSections(blocks, min) {
  if (!Array.isArray(blocks) || (min === undefined && !blocks.some(isSectionToc))) return { path: null, changed: false };
  const sections = sectionsOf(blocks);
  const owned = sections.map(() => []);
  const ops = [];
  let s = -1;
  blocks.forEach((b, i) => {
    while (s + 1 < sections.length && sections[s + 1].at < i) s++;
    if (!isSectionToc(b)) return;
    if (s < 0) ops.push({ i, remove: true });
    else owned[s].push(i);
  });
  const touched = [];
  sections.forEach((sec, k) => {
    const [first, ...extra] = owned[k];
    const want = min === undefined ? first !== undefined : sec.items.length >= min;
    for (const i of want ? extra : owned[k]) ops.push({ i, remove: true });
    if (!want) return;
    const id = `${sec.anchor}-contents`;
    if (first === undefined) {
      const block = { type: 'toc', id, scope: 'section', heading: sec.anchor, items: sec.items };
      // Under the heading, after a main contents that sits right there.
      const next = blocks[sec.at + 1];
      ops.push({ i: sec.at + (isMap(next) && next.type === 'toc' && !isSectionToc(next) ? 2 : 1), block });
      return touched.push(block);
    }
    const block = blocks[first];
    const before = JSON.stringify([block.id, block.heading, block.items]);
    put(block, 'id', id);
    put(block, 'heading', sec.anchor);
    put(block, 'items', sec.items);
    if (JSON.stringify([block.id, block.heading, block.items]) !== before) touched.push(block);
  });
  if (!ops.length && !touched.length) return { path: null, changed: false };
  for (const op of ops) if (op.remove) op.after = blocks[op.i - 1];
  ops.sort((a, b) => b.i - a.i);
  for (const op of ops) {
    if (op.remove) blocks.splice(op.i, 1);
    else blocks.splice(op.i, 0, op.block);
  }
  const at = touched.map((b) => blocks.indexOf(b)).concat(ops.filter((op) => op.remove).map((op) => blocks.indexOf(op.after) + 1));
  return { path: `/blocks/${at.reduce((a, b) => (b < a ? b : a))}`, changed: true };
}
