// SPDX-License-Identifier: Apache-2.0
// merge's link rewrite: a link from one input to another (b.json, b.json#setup), or to its own
// #name, becomes the #anchor that place has in the merged doc, so no link points at a joined file; any
// other relative address is written for the folder the merged doc goes to (split's parts use it too).

import path from 'node:path';
import { fragment, isRelative, target } from './commands/links.js';
import { eachBlock } from './commands/outline.js';
import { addresses } from './link-list.js';
import { hash, headingAnchors, hrefTo } from './move-section-core.js';

export { hash, headingAnchors };

const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';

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

/**
 * `href`, written in the doc `from`, as the doc `to` names the same file, its ?query and #fragment kept.
 * As written when both docs are in one folder, and when it names no file beside its doc: a URL, /path or #name.
 */
export function rebased(href, from, to) {
  const [was, now] = [from, to].map((file) => path.dirname(path.resolve(file)));
  // Trimmed, as a browser reads it: ' https://a.example' is a URL, not a file.
  const at = href.trim();
  const part = at.replace(/[?#][\s\S]*$/, '');
  if (was === now || part === '' || !isRelative(at)) return href;
  // hrefTo gives '' for the folder `to` is in.
  return (hrefTo(now, path.resolve(was, target(at)), part, path) || '.') + at.slice(part.length);
}

/**
 * Rewrite, in place, each link from an input to an input (its file, file#name, or its own #name)
 * to the #anchor that place has in `blocks`, the merged doc; a bare file goes to the block the
 * input's `top` names (its --headings heading, else its first block) when that has an anchor. Any other
 * relative address is rebased to `output`, the file the merged doc goes to, and left when that is null
 * (stdout); URLs and own #names no input has are left. Returns [{ input, path, from, to }].
 */
export function relinkInputs(blocks, inputs, output = null) {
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
      const name = fragment(a.href);
      const block = name === '' ? (own ? undefined : to?.top) : to?.places.get(name);
      const anchor = block === undefined ? null : nameOf(block);
      let href = a.href;
      if (anchor !== null) href = hash(anchor);
      else if (!own && output !== null) href = rebased(a.href, input.file, output);
      if (href === a.href) continue;
      for (const set of a.sets) set(href);
      out.push({ input: input.name, path: input.base + a.path.slice('/blocks'.length), from: a.href, to: href });
    }
  }
  return out;
}
