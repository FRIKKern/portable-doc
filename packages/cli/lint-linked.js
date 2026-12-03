// SPDX-License-Identifier: Apache-2.0
// linked-heading-id: a heading with no id whose anchor links reach. Its anchor comes from its words, so
// those links break the day someone edits the words; lint --fix gives it that anchor as its id. Links are
// read and resolved as links --check reads them (link-list.js), each caller passing the resolver its links
// check uses. No file or process access, so the playground bundles it.

import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { fragment, isRelative, links } from './link-list.js';

const bump = (counts, name) => counts.set(name, (counts.get(name) ?? 0) + 1);

/** A doc's #name links counted on their own (`list` as links() gives them): a Map of #name to how many reach it. */
export function ownAnchorLinks(list) {
  const counts = new Map();
  for (const l of list) if (l.href.startsWith('#') && fragment(l.href) !== '') bump(counts, fragment(l.href));
  return counts;
}

/**
 * For docs [{ name, blocks }], each name's Map of #name to how many links reach it: each doc's #name links,
 * and its relative links whose file `resolve(name, href)` names as one of the docs, as links --check resolves them.
 */
export function anchorLinks(docs, resolve) {
  const out = new Map(docs.map((d) => [d.name, new Map()]));
  for (const d of docs) {
    for (const l of links(d.blocks)) {
      const name = fragment(l.href);
      const to = name === '' ? undefined : l.href.startsWith('#') ? d.name : isRelative(l.href) ? resolve(d.name, l.href) : undefined;
      if (out.has(to)) bump(out.get(to), name);
    }
  }
  return out;
}

/**
 * Each heading of `heads` (lint-core.js headings of `blocks`) with no id whose anchor `counts` reaches:
 * { path, anchor, count }. One whose anchor is already a block's id is left out: that id is what the links reach.
 */
export function linkedHeadings(blocks, heads, counts) {
  if (!counts.size) return [];
  const ids = new Set();
  eachBlock(blocks, (b) => void (typeof b.id === 'string' && ids.add(b.id)));
  const names = anchors(heads);
  return heads.flatMap((h, i) => ((h.id ?? '').trim() === '' && counts.has(names[i]) && !ids.has(names[i]) ? [{ path: h.path, anchor: names[i], count: counts.get(names[i]) }] : []));
}
