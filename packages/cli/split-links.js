// SPDX-License-Identifier: Apache-2.0
// split's link rewrite, merge's inverse: a #name whose heading or block went to another part becomes
// ./NN-part.json#anchor, and one whose anchor changes in its own part (setup-2 -> setup) follows it;
// a relative image or file link is written for the parts' folder (merge-links.js rebaser).

import path from 'node:path';
import { fragment } from './commands/links.js';
import { eachBlock } from './commands/outline.js';
import { addresses } from './link-list.js';
import { hash, headingAnchors, rebaser } from './merge-links.js';
import { places } from './move-section-core.js';

export { places };

const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';

/**
 * Rewrite, in place, each #link in `parts` ([{ file, doc }], in order, cut from `whole`'s blocks) to
 * where its target is now: ./<part file>#anchor when another part holds it, #anchor when its own part
 * names it otherwise. Names the whole doc does not have are left. With `from`, the file the whole doc was
 * read from, each other relative address still names the file it named there; one that named no file there but
 * names a part (./02-setup.json, written ahead of the split) or one of `beside`, the other files this run
 * writes, is left. Returns [{ file, path, from, to }].
 */
export function relinkParts(whole, parts, from = null, beside = []) {
  const where = places(whole);
  const home = new Map();
  parts.forEach((p, i) => eachBlock(p.doc.blocks, (b) => void home.set(b, i)));
  const names = parts.map((p) => {
    const now = new Map(headingAnchors(p.doc.blocks).map(([anchor, b]) => [b, anchor]));
    return (b) => now.get(b) ?? (hasId(b) ? b.id : null);
  });
  const made = new Set([...parts.map((p) => p.file), ...beside].map((file) => path.resolve(file)));
  // Every part goes to one folder.
  const rebased = from === null || !parts.length ? null : rebaser(from, parts[0].file, made);
  const out = [];
  parts.forEach((p, i) => {
    for (const a of addresses(p.doc.blocks)) {
      const name = a.href.startsWith('#') ? fragment(a.href) : '';
      const block = name === '' ? undefined : where.get(name);
      const j = block === undefined ? undefined : home.get(block);
      const anchor = j === undefined ? null : names[j](block);
      let to = a.href;
      if (anchor !== null && !(j === i && anchor === name)) to = `${j === i ? '' : `./${path.basename(parts[j].file)}`}${hash(anchor)}`;
      else if (rebased) to = rebased(a.href);
      if (to === a.href) continue;
      for (const set of a.sets) set(to);
      out.push({ file: p.file, path: a.path, from: a.href, to });
    }
  });
  return out;
}
