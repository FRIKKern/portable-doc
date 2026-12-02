// SPDX-License-Identifier: Apache-2.0
// Wikilinks made real links, for render --wikilinks and book: each [[target]] or [[target#heading]] that names
// a doc (title or file name, case ignored, as links --check matches) becomes the address of that doc's output.

import { slug } from './anchors.js';
import { missingWikilinks } from './wikilinks.js';
import { shown } from './words.js';

/**
 * A resolver for one doc's wikilinks: target to the address `hrefOf(page)` gives its doc, then '#anchor'
 * for a heading anchor or block id in it; [[#anchor]] is one in this doc (`file`, a file of `pages`,
 * from wikiPages), written '#anchor' alone. A target no page or anchor matches, or with no address, gives null.
 */
export function wikiResolver(file, pages, hrefOf) {
  return (target) => {
    const cut = target.indexOf('#');
    const page = (cut < 0 ? target : target.slice(0, cut)).trim();
    const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
    const key = page.toLowerCase();
    const hit = page === '' ? pages.find((p) => p.file === file) : pages.find((p) => p.keys.has(key));
    if (hit === undefined) return null;
    let anchor = '';
    if (heading !== '') {
      const found = hit.anchors.find((a) => a.toLowerCase() === heading.toLowerCase()) ?? hit.anchors.find((a) => a.toLowerCase() === slug(heading));
      if (found === undefined) return null;
      anchor = `#${encodeURIComponent(found)}`;
    }
    const href = `${page === '' ? '' : hrefOf(hit)}${anchor}`;
    return href === '' ? null : href;
  };
}

/** One stderr line per wikilink of `doc` that names no doc or anchor among `pages`, with the nearest it may mean. */
export function unmatchedLines(name, file, doc, pages) {
  return missingWikilinks(file, doc, pages).missing.map(
    (m) => `${name}: ${shown(m.href)} at ${shown(m.path)} names no doc, left as written${m.near === undefined ? '' : `; did you mean ${shown(m.near)}?`}\n`,
  );
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The React renderer's wikilink option from a resolver: a resolved wikilink is an <a> to its address, its words kept
 * from the renderer's own span; an unresolved one keeps that span.
 */
export const htmlWikilink = (resolve) => (node, html) => {
  const target = node.attrs !== null && typeof node.attrs === 'object' && typeof node.attrs.target === 'string' ? node.attrs.target : node.target;
  const href = typeof target === 'string' ? resolve(target.trim()) : null;
  const words = /^<span\b[^>]*>([\s\S]*)<\/span>$/.exec(html);
  return href === null || words === null ? html : `<a href="${escHtml(href)}" class="bp-wikilink">${words[1]}</a>`;
};
