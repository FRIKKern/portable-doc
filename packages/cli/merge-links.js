// SPDX-License-Identifier: Apache-2.0
// merge: a link from one input to another (b.json, b.json#setup) rewritten to its place inside the merged doc.

import path from 'node:path';
import { anchors } from './anchors.js';
import { isRelative } from './commands/links.js';
import { eachBlock, outline } from './commands/outline.js';
import { addresses } from './link-list.js';

const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Each heading block under `blocks` with its anchor, as render --heading-ids writes it; `idOf` gives the id it is read with. */
function headingAnchors(blocks, idOf = (id) => id) {
  const at = new Map();
  eachBlock(blocks, (b, p) => at.set(p, b));
  const heads = outline(blocks).map((h) => ({ ...h, id: h.id === null ? null : idOf(h.id) }));
  return new Map(anchors(heads).map((a, i) => [at.get(heads[i].path), a]));
}

/** The names a link into one input could end in, each with its name in the merged doc; '' for the bare file. */
function namesIn(input, from, merged) {
  const names = new Map();
  eachBlock(input.list, (b) => {
    if (typeof b.id === 'string' && b.id.trim() !== '') names.set(from.get(b.id) ?? b.id, b.id);
  });
  for (const [b, a] of headingAnchors(input.list, (id) => from.get(id) ?? id)) if (!names.has(a)) names.set(a, merged.get(b));
  const top = input.list[0];
  const start = input.heading ? input.heading.id : merged.get(top) ?? (typeof top?.id === 'string' && top.id !== '' ? top.id : undefined);
  if (start !== undefined) names.set('', start);
  return names;
}

/**
 * Rewrite each link between the merged inputs ({ name, file, list, base, heading }) to '#' and the place in
 * the merged `blocks`, with renames ({ input, from, to }) applied: [{ input, path, from, to }] for stderr.
 */
export function relinkInputs(blocks, inputs, renames) {
  const merged = headingAnchors(blocks);
  const files = inputs.map((i) => (i.file === '-' ? null : path.resolve(i.file)));
  const names = inputs.map((i) => namesIn(i, new Map(renames.filter((r) => r.input === i.name).map((r) => [r.to, r.from])), merged));
  const out = [];
  inputs.forEach((input, n) => {
    if (files[n] === null) return;
    for (const { href, path: at, sets } of addresses(input.list)) {
      if (!isRelative(href)) continue;
      const hash = href.indexOf('#');
      const file = path.resolve(path.dirname(files[n]), decoded(href.replace(/[?#][\s\S]*$/, '')));
      const target = files.indexOf(file);
      const to = target < 0 ? undefined : names[target].get(hash < 0 ? '' : decoded(href.slice(hash + 1)));
      if (to === undefined) continue;
      for (const set of sets) set(`#${to}`);
      out.push({ input: input.name, path: input.base + at.slice('/blocks'.length), from: href, to: `#${to}` });
    }
  });
  return out;
}
