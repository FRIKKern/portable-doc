// SPDX-License-Identifier: Apache-2.0
// render --wikilinks and book: each [[target]] or [[target#heading]] that names a doc, matched as links --check
// matches it (wikilinks.js), becomes a link to that doc's output; one that names none stays as written and is listed.

import fs from 'node:fs';
import path from 'node:path';
import { slug } from './anchors.js';
import { jsonFiles } from './check.js';
import { parseDoc } from './shared.js';
import { shown } from './words.js';
import { missingWikilinks, wikiPages } from './wikilinks.js';

const anchorPart = (anchor) => (anchor === '' ? '' : `#${encodeURIComponent(anchor)}`);

/**
 * `file`'s wikilinks resolved among `pages` (wikiPages), case ignored: (target) => an address, or null when
 * no page or heading matches. `href(page, anchor)` is the address of that page's output ('' anchor for none);
 * a heading in `file` itself is '#anchor'.
 */
export function wikiResolver(file, pages, href) {
  return (target) => {
    const cut = target.indexOf('#');
    const name = (cut < 0 ? target : target.slice(0, cut)).trim();
    const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
    const key = name.toLowerCase();
    const page = name === '' ? pages.find((p) => p.file === file) : pages.find((p) => p.keys.has(key));
    if (page === undefined) return null;
    let anchor = '';
    if (heading !== '') {
      anchor = page.anchors.find((a) => a.toLowerCase() === heading.toLowerCase()) ?? page.anchors.find((a) => a.toLowerCase() === slug(heading));
      if (anchor === undefined) return null;
    }
    if (page.file === file && anchor !== '') return anchorPart(anchor);
    if (page.file === '-' || name === '') return null;
    return href(page, anchor);
  };
}

/** The address of `page`'s rendered file, from beside `from` (the doc being rendered; '-' is the working folder), .json made `ext`. */
export const besideHref = (from, ext) => (page, anchor) => {
  const dir = from === '-' ? process.cwd() : path.dirname(path.resolve(from));
  const rel = path.relative(dir, path.resolve(page.file)).replace(/\.json$/i, ext);
  return rel.split(path.sep).map(encodeURIComponent).join('/') + anchorPart(anchor);
};

/** The React renderer's wikilink option for `resolve`: a resolved one is an <a> to its address, its words kept. */
export const wikiHtml = (resolve) => (node, html) => {
  const raw = typeof node.target === 'string' ? node.target : node.attrs !== null && typeof node.attrs === 'object' ? node.attrs.target : undefined;
  const href = typeof raw === 'string' ? resolve(raw.trim()) : null;
  const open = /^<span data-wikilink="([^"]*)" class="bp-wikilink bp-wikilink--unresolved">/;
  if (!href || !open.test(html) || !html.endsWith('</span>')) return html;
  const esc = href.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return html.replace(open, (_, t) => `<a href="${esc}" data-wikilink="${t}" class="bp-wikilink">`).slice(0, -'</span>'.length) + '</a>';
};

/** The wikiPages of the readable .json docs under `folder`, the doc being rendered ({ file, doc }) first in place of its own file. */
export function folderPages(folder, self) {
  const docs = [self];
  for (const at of jsonFiles(folder)) {
    if (self.file !== '-' && path.resolve(at) === path.resolve(self.file)) continue;
    let text;
    try {
      text = fs.readFileSync(at, 'utf8');
    } catch {
      continue; // an unreadable file is no page
    }
    const parsed = parseDoc(at, text);
    if (!parsed.failure) docs.push({ file: at, doc: parsed.doc });
  }
  return wikiPages(docs);
}

/** One stderr line per wikilink in `doc` that names no page or heading, with the nearest real one. */
export const unmatchedLines = (name, file, doc, pages) =>
  missingWikilinks(file, doc, pages).missing.map((l) => `${name}: wikilink ${shown(l.href)} at ${shown(l.path)} names no doc, kept as written${l.near === undefined ? '' : `; did you mean ${shown(l.near)}?`}\n`);
