// SPDX-License-Identifier: Apache-2.0
// `anchors --unused`: the heading anchors and block ids in a set of docs that no doc in it links to.
// Links resolve as links --check resolves them: a #name in the doc itself, a relative file.json#name
// from the doc's folder, a [[Doc#Heading]] wikilink as render matches it; a toc block's items count too.

import path from 'node:path';
import { eachBlock } from './block-walk.js';
import { fragment, isRelative, resolved } from './commands/links.js';
import { allLinks, wikiPages } from './wikilinks.js';
import { wikiTarget } from './wikilink-links.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** The anchors a toc block links to: its items' anchors, or, with no items, every heading within its depth. */
function tocAnchors(block, names) {
  if (Array.isArray(block.items)) return block.items.filter((i) => isMap(i) && typeof i.anchor === 'string').map((i) => i.anchor);
  const heads = [...names].filter(([, n]) => n.level !== null);
  const top = heads.reduce((min, [, n]) => Math.min(min, n.level), Infinity);
  const depth = Number.isInteger(block.depth) && block.depth > 0 ? block.depth : Infinity;
  return heads.filter(([, n]) => n.level < top + depth).map(([a]) => a);
}

/**
 * `docs` [{ file, name, names }] (names as namesOf reads them, doc the parsed doc): for each doc whose
 * anchors nothing links to, { file: name, unused: [{ anchor, text, level }] }, headings by level (top
 * first, then doc order), block ids after them (text and level null). Headings above `minLevel` are left out.
 */
export function unusedAnchors(docs, { ignoreToc = false, minLevel = 1 } = {}) {
  const byFile = new Map(docs.map((d) => [path.resolve(d.file), d]));
  const pages = wikiPages(docs.map((d) => ({ file: d.file, doc: d.doc })));
  const used = new Set();
  const use = (d, anchor) => d && used.add(`${path.resolve(d.file)}\0${anchor}`);
  docs.forEach((d, i) => {
    const blocks = blocksOf(d.doc);
    for (const l of allLinks(blocks)) {
      if (l.kind === 'wikilink') {
        const hit = wikiTarget(l.target.trim(), pages, pages[i]);
        if (hit && hit.anchor !== '') use(docs[pages.indexOf(hit.page)], hit.anchor);
      } else if (l.href.startsWith('#')) use(d, fragment(l.href));
      else if (isRelative(l.href) && fragment(l.href) !== '') use(byFile.get(resolved(d.file, l.href)), fragment(l.href));
    }
    if (!ignoreToc) eachBlock(blocks, (b) => b.type === 'toc' && tocAnchors(b, d.names).forEach((a) => use(d, a)));
  });
  const out = [];
  for (const d of docs) {
    const rank = (n) => n.level ?? 7;
    const unused = [...d.names]
      .filter(([a, n]) => !used.has(`${path.resolve(d.file)}\0${a}`) && (n.level === null || n.level >= minLevel))
      .map(([anchor, n]) => ({ anchor, text: n.heading, level: n.level }))
      .sort((a, b) => rank(a) - rank(b));
    if (unused.length) out.push({ file: d.name, unused });
  }
  return out;
}
