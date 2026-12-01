// SPDX-License-Identifier: Apache-2.0
// merge's link rewrite: a link from one input to another (b.json, b.json#setup), or to its own
// #name, becomes the #anchor that place has in the merged doc, so no link points at a joined file.

import path from 'node:path';
import { anchors } from './anchors.js';
import { fragment, isRelative, target } from './commands/links.js';
import { eachBlock, isHeading, outline } from './commands/outline.js';
import { addresses } from './link-list.js';

const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';

/** Each heading under `blocks` paired with its anchor, in order, as links --check and render --heading-ids read them. */
export function headingAnchors(blocks) {
  const heads = [];
  eachBlock(blocks, (b) => void (isHeading(b) && heads.push(b)));
  return anchors(outline(blocks)).map((name, i) => [name, heads[i]]);
}

/**
 * Each input as merge reads it, before any id is renamed: { name, file, list, base, places }, file
 * resolved (null for stdin), places each #name the input's own links can reach mapped to its block.
 */
export function targetsOf(docs) {
  return docs.map(({ name, file, doc }) => {
    const list = Array.isArray(doc) ? doc : doc.blocks;
    const places = new Map();
    for (const [anchor, b] of headingAnchors(list)) if (!places.has(anchor)) places.set(anchor, b);
    eachBlock(list, (b) => void (hasId(b) && !places.has(b.id) && places.set(b.id, b)));
    return { name, file: file === '-' ? null : path.resolve(file), list, base: Array.isArray(doc) ? '' : '/blocks', places };
  });
}

// An anchor as a #link: spaces, % and parentheses percent-encoded, as outline --markdown writes them.
export const hash = (id) => `#${id.replace(/[\s%]/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))}`;

/**
 * Rewrite, in place, each link from an input to an input (its file, file#name, or its own #name)
 * to the #anchor that place has in `blocks`, the merged doc; a bare file goes to the block the
 * input's `top` names (its --headings heading, else its first block) when that has an anchor. Links to
 * other files, URLs and names no input has are left as they are. Returns [{ input, path, from, to }].
 */
export function relinkInputs(blocks, inputs) {
  const now = new Map(headingAnchors(blocks).map(([anchor, b]) => [b, anchor]));
  const nameOf = (b) => now.get(b) ?? (hasId(b) ? b.id : null);
  const byFile = new Map();
  for (const i of inputs) if (i.file !== null && !byFile.has(i.file)) byFile.set(i.file, i);
  const out = [];
  for (const input of inputs) {
    for (const a of addresses(input.list)) {
      const own = a.href.startsWith('#');
      if (!own && !(isRelative(a.href) && input.file !== null)) continue;
      const to = own ? input : byFile.get(path.resolve(path.dirname(input.file), target(a.href)));
      if (to === undefined) continue;
      const name = fragment(a.href);
      const block = name === '' ? (own ? undefined : to.top) : to.places.get(name);
      const anchor = block === undefined ? null : nameOf(block);
      if (anchor === null || hash(anchor) === a.href) continue;
      for (const set of a.sets) set(hash(anchor));
      out.push({ input: input.name, path: input.base + a.path.slice('/blocks'.length), from: a.href, to: hash(anchor) });
    }
  }
  return out;
}
