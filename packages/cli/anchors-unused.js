// SPDX-License-Identifier: Apache-2.0
// `anchors --unused`: the heading anchors and block ids of the docs given that no doc among them links to,
// each link found and resolved as links --check finds and resolves it, and a toc block's shown items counted too.

import path from 'node:path';
import { eachBlock } from './block-walk.js';
import { fragment, isRelative, resolved } from './commands/links.js';
import { links } from './link-list.js';
import { wikiTarget } from './wikilink-links.js';
import { wikiPages, wikilinks } from './wikilinks.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

// A toc item's level as the renderer reads it: a whole number or digit string above 0, else 1.
const tocLevel = (raw) => {
  const n = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : raw;
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
};

/** The anchors a toc block links to, as it renders: items with text, `depth` levels (default 2) from the top one listed. */
export function tocAnchors(block) {
  const items = (Array.isArray(block.items) ? block.items : []).filter((it) => isMap(it) && typeof it.text === 'string' && it.text !== '');
  if (!items.length) return [];
  const depth = Number.isInteger(block.depth) && block.depth > 0 ? Math.min(block.depth, 6) : 2;
  const top = items.reduce((min, it) => Math.min(min, tocLevel(it.level)), Infinity);
  return items.filter((it) => tocLevel(it.level) - top < depth && typeof it.anchor === 'string' && it.anchor !== '').map((it) => it.anchor);
}

/**
 * The names of each doc in `docs` ([{ file, name, doc, names }], names as namesOf reads them) that no doc in
 * `docs` links to: [{ file: name, unused: [{ anchor, text, level }] }] for each doc with any, headings by level
 * (top first) then block ids, each in doc order. A #name links within its doc, a relative address with
 * #name into the doc at that file, a [[Doc#heading]] into the doc it names; a toc block links to the items
 * it shows unless `ignoreToc`. Headings above `minLevel` (1 is the top) are left out.
 */
export function unusedAnchors(docs, { ignoreToc = false, minLevel = 1 } = {}) {
  const used = new Map(docs.map((d) => [path.resolve(d.file), new Set()]));
  const use = (file, anchor) => used.get(path.resolve(file))?.add(anchor);
  const pages = wikiPages(docs);
  // Pages by each lowercased name, in input order, so a [[target]] is matched among its few candidates only.
  const named = new Map();
  for (const p of pages) {
    for (const k of p.keys) {
      if (named.has(k)) named.get(k).push(p);
      else named.set(k, [p]);
    }
  }
  docs.forEach((d, i) => {
    const blocks = blocksOf(d.doc);
    for (const l of links(blocks)) {
      const name = fragment(l.href);
      if (name === '') continue;
      if (l.href.startsWith('#')) use(d.file, name);
      else if (isRelative(l.href)) use(resolved(d.file, l.href), name);
    }
    for (const w of wikilinks(blocks)) {
      const key = w.target.split('#')[0].trim().toLowerCase();
      const hit = wikiTarget(w.target.trim(), key === '' ? [] : (named.get(key) ?? []), pages[i]);
      if (hit && hit.anchor !== '') use(hit.page.file, hit.anchor);
    }
    if (!ignoreToc) eachBlock(blocks, (b) => b.type === 'toc' && tocAnchors(b).forEach((a) => use(d.file, a)));
  });
  const out = [];
  for (const d of docs) {
    const seen = used.get(path.resolve(d.file));
    const rows = [...d.names]
      .filter(([anchor, n]) => !seen.has(anchor) && (n.level === null || n.level >= minLevel))
      .map(([anchor, n]) => ({ anchor, text: n.heading, level: n.level, type: n.type }));
    rows.sort((a, b) => (a.level ?? 7) - (b.level ?? 7));
    if (rows.length) out.push({ file: d.name, unused: rows });
  }
  return out;
}
