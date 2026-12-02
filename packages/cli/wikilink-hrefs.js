// SPDX-License-Identifier: Apache-2.0
// render --wikilinks and book: each [[target]] that names a doc, as links --check matches it (wikilinks.js),
// turned into a link to that doc's output; the rest stay as written and are listed.

import path from 'node:path';
import { slug } from './anchors.js';
import { missingWikilinks } from './wikilinks.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const escAttr = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The address of `target` ('Guide', 'Guide#install', '#install') written in `file`, among `pages` (wikiPages):
 * `href(page)` of the doc whose title or file name it names, case ignored, with the #anchor of the heading or
 * block id it names. undefined when no doc, or no such heading in it, matches.
 */
export function wikiResolver(file, pages, href) {
  return (target) => {
    const cut = target.indexOf('#');
    const page = (cut < 0 ? target : target.slice(0, cut)).trim();
    const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
    const key = page.toLowerCase();
    const hit = page === '' ? pages.find((p) => p.file === file) : pages.find((p) => p.keys.has(key));
    if (hit === undefined || (page === '' && heading === '')) return undefined;
    let anchor = '';
    if (heading !== '') {
      const found = hit.anchors.find((a) => a.toLowerCase() === heading.toLowerCase()) ?? hit.anchors.find((a) => a.toLowerCase() === slug(heading));
      if (found === undefined) return undefined;
      anchor = `#${encodeURIComponent(found)}`;
    }
    // A link within this doc is its #anchor alone.
    const to = page === '' || hit.file === '-' ? '' : href(hit);
    return to + anchor || '#';
  };
}

/** `file`'s output beside it, as an address from the folder `from`: guide.json gives guide.html for '.html'. */
export const outputHref = (from, ext) => (page) =>
  path
    .relative(from, path.resolve(page.file.replace(/\.json$/i, '') + ext))
    .split(path.sep)
    .map(encodeURIComponent)
    .join('/');

/** The React renderer's wikilink option: a resolved wikilink is an <a href> around its words; the rest stay its default span. */
export const htmlWikilink = (resolve) => (node, html) => {
  const target = typeof node.target === 'string' ? node.target : isMap(node.attrs) && typeof node.attrs.target === 'string' ? node.attrs.target : '';
  const href = resolve(target.trim());
  const open = /^<span data-wikilink="([^"]*)" class="bp-wikilink bp-wikilink--unresolved">/.exec(html);
  if (href === undefined || !open || !html.endsWith('</span>')) return html;
  return `<a href="${escAttr(href)}" data-wikilink="${open[1]}" class="bp-wikilink">${html.slice(open[0].length, -'</span>'.length)}</a>`;
};

/** A stderr line for each wikilink in `doc` (`file` among `pages`, shown as `name`) that matches no page, with the nearest real one. */
export const unmatchedLines = (file, doc, pages, name = file) =>
  missingWikilinks(file, doc, pages).missing.map(
    (m) => `${shown(name)}: ${shown(m.href)} at ${m.path} matches no doc${m.near === undefined ? '' : `, did you mean ${shown(m.near)}?`}; left as written\n`,
  );
