// SPDX-License-Identifier: Apache-2.0
// `anchors --unused`: the heading anchors and block ids no doc in the set links to, found with the
// resolution `links --check` uses: #name in its own doc, file.json#name across docs, [[Doc#Heading]].

import path from 'node:path';
import { eachBlock } from './block-walk.js';
import { fragment, isRelative, resolved } from './commands/links.js';
import { links } from './link-list.js';
import { wikiAnchor, wikiPages, wikiTarget, wikilinks } from './wikilinks.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/**
 * The anchors no doc in `docs` reaches: `docs` is [{ file, name, doc, names }], names as namesOf gives them.
 * A link counts from any doc in the set; a toc block's items count as links into their own doc unless
 * `ignoreToc`. Headings above `minLevel` (h1 under 2) are left out. Returns [{ file, unused: [{ anchor, text, level }] }]
 * for each doc with any, top-level headings first, block ids (level null) last, document order within a level.
 */
export function unusedAnchors(docs, { ignoreToc = false, minLevel = 1 } = {}) {
  const byPath = new Map(docs.map((d) => [path.resolve(d.file), d]));
  const used = new Map(docs.map((d) => [d, new Set()]));
  const mark = (d, name) => d && typeof name === 'string' && name !== '' && used.get(d).add(name);
  const pages = wikiPages(docs.map(({ file, doc }) => ({ file, doc })));
  const docOf = new Map(pages.map((p, i) => [p, docs[i]]));
  for (const d of docs) {
    const blocks = blocksOf(d.doc);
    for (const l of links(blocks)) {
      if (l.href.startsWith('#')) mark(d, fragment(l.href));
      else if (isRelative(l.href)) mark(byPath.get(resolved(d.file, l.href)), fragment(l.href));
    }
    for (const w of wikilinks(blocks)) {
      const { heading, hit } = wikiTarget(d.file, w.target, pages);
      if (hit !== undefined && heading !== '') mark(docOf.get(hit), wikiAnchor(hit, heading));
    }
    if (ignoreToc) continue;
    eachBlock(blocks, (b) => {
      if (b.type === 'toc' && Array.isArray(b.items)) for (const item of b.items) if (isMap(item)) mark(d, item.anchor);
    });
  }
  const rank = (level) => level ?? 7;
  return docs
    .map((d) => ({
      file: d.name,
      unused: [...d.names]
        .filter(([anchor, n]) => !used.get(d).has(anchor) && (n.level === null || n.level >= minLevel))
        .map(([anchor, n]) => ({ anchor, text: n.heading, level: n.level }))
        .sort((a, b) => rank(a.level) - rank(b.level)),
    }))
    .filter((d) => d.unused.length);
}
