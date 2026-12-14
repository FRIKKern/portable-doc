// SPDX-License-Identifier: Apache-2.0
// An import's headings tidied so lint (packages/cli/lint-core.js) finds no problem the import made:
// levels that start at 1 or 2 and never jump, and no two headings with one anchor. readHtml runs
// both on what it read: a page's h1 title over h3 sections, or two "Usage" h2s on one page.

import { slug } from './heading-anchors.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const step = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

// Each heading under `blocks`, nested ones too, in document order, with its JSON Pointer.
function headings(blocks) {
  const out = [];
  const walk = (v, path) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}/${i}`));
    else if (isMap(v)) {
      if (v.type === 'heading') out.push({ block: v, path });
      for (const [k, x] of Object.entries(v)) walk(x, `${path}/${step(k)}`);
    }
  };
  walk(blocks, '/blocks');
  return out;
}

/**
 * Moves headings up, in place, so the first is h1 or h2 and none is more than one level under the
 * heading before it: a heading sits one under the nearest earlier heading it was under, and h1 or
 * h2 under none. A doc that already starts at h1 or h2 and never jumps is left as it is. The moved
 * headings, as { block, path }.
 */
export function levelHeadings(blocks) {
  const moved = [];
  const open = [];
  for (const h of headings(blocks)) {
    const from = h.block.level;
    while (open.length && open.at(-1).from >= from) open.pop();
    const to = open.length ? open.at(-1).to + 1 : Math.min(from, 2);
    open.push({ from, to });
    if (to === from) continue;
    h.block.level = to;
    moved.push(h);
  }
  return moved;
}

// A heading's words as plain text writes them, its anchor made from them: a link's address after
// its words, as inline.js writes one.
const plain = (nodes) =>
  Array.isArray(nodes)
    ? nodes
        .map((n) => {
          if (n?.type === 'text' || n?.type === 'code') return n.value;
          const words = plain(n?.children);
          const href = n?.type === 'link' && typeof n.href === 'string' ? n.href : '';
          return href && !href.startsWith('#') && words.trim() !== href ? `${words} (${href})` : words;
        })
        .join('')
    : '';

/**
 * Gives repeated heading anchors numbered ids in place: usage, usage-2, usage-3. The first
 * explicit id keeps its anchor. When every anchor for a base comes from a slug, the first
 * heading with that slug keeps it. A suffix never takes another heading's anchor. Returns
 * the numbered headings, as { block, path }.
 * Each base remembers the next number to try, so n repeats cost n tries in all. Each number
 * tried is charged its anchor's length on the import's meter (import-work.js).
 */
export function numberAnchors(blocks, meter = null) {
  const list = headings(blocks).map((h) => {
    const id = typeof h.block.id === 'string' ? h.block.id.trim() : '';
    return { ...h, id, base: id || slug(plain(h.block.content).trim()) || 'section' };
  });
  const taken = new Map();
  for (const h of list) {
    const owner = taken.get(h.base);
    if (!owner || (h.id && !owner.id)) taken.set(h.base, h);
  }
  const numbered = [];
  // Each base's next number to try: one tried and taken stays taken, so a repeat starts where the last stopped.
  const next = new Map();
  for (const h of list) {
    if (taken.get(h.base) === h) continue;
    let n = next.get(h.base) ?? 2;
    let tried = 1;
    for (; taken.has(`${h.base}-${n}`); tried++) n++;
    next.set(h.base, n + 1);
    meter?.spend(tried * (h.base.length + 8));
    const id = `${h.base}-${n}`;
    taken.set(id, h);
    h.block.id = id;
    numbered.push({ block: h.block, path: h.path });
  }
  return numbered;
}
