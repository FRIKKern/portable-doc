// SPDX-License-Identifier: Apache-2.0
// split's link rewrite, merge's inverse: a #name whose heading or block went to another part becomes
// ./NN-part.json#anchor, and one whose anchor changes in its own part (setup-2 -> setup) follows it.

import path from 'node:path';
import { fragment } from './commands/links.js';
import { eachBlock } from './commands/outline.js';
import { addresses } from './link-list.js';
import { hash, headingAnchors } from './merge-links.js';

const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';

/** Each #name `blocks` can reach mapped to its block: heading anchors, then block ids; the first one wins. */
export function places(blocks) {
  const out = new Map();
  for (const [anchor, b] of headingAnchors(blocks)) if (!out.has(anchor)) out.set(anchor, b);
  eachBlock(blocks, (b) => void (hasId(b) && !out.has(b.id) && out.set(b.id, b)));
  return out;
}

/**
 * Rewrite, in place, each #link in `parts` ([{ file, doc }], in order, cut from `whole`'s blocks) to
 * where its target is now: ./<part file>#anchor when another part holds it, #anchor when its own part
 * names it otherwise. Names the whole doc does not have are left. Returns [{ file, path, from, to }].
 */
export function relinkParts(whole, parts) {
  const where = places(whole);
  const home = new Map();
  parts.forEach((p, i) => eachBlock(p.doc.blocks, (b) => void home.set(b, i)));
  const names = parts.map((p) => {
    const now = new Map(headingAnchors(p.doc.blocks).map(([anchor, b]) => [b, anchor]));
    return (b) => now.get(b) ?? (hasId(b) ? b.id : null);
  });
  const out = [];
  parts.forEach((p, i) => {
    for (const a of addresses(p.doc.blocks)) {
      const name = a.href.startsWith('#') ? fragment(a.href) : '';
      const block = name === '' ? undefined : where.get(name);
      const j = block === undefined ? undefined : home.get(block);
      const anchor = j === undefined ? null : names[j](block);
      if (anchor === null || (j === i && anchor === name)) continue;
      const to = `${j === i ? '' : `./${path.basename(parts[j].file)}`}${hash(anchor)}`;
      for (const set of a.sets) set(to);
      out.push({ file: p.file, path: a.path, from: a.href, to });
    }
  });
  return out;
}
