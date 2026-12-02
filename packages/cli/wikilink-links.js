// SPDX-License-Identifier: Apache-2.0
// render --wikilinks and book: each [[target]] that names a doc, as links --check matches it (wikilinks.js),
// made a link to that doc's output; one that names none stays as written and is listed with did-you-mean.

import { slug } from './anchors.js';
import { missingWikilinks } from './wikilinks.js';
import { shown } from './words.js';

/** The { page, anchor } a [[target]] names among `pages` (wikiPages), case ignored, or null; [[#x]] is in `here`. */
export function wikiTarget(target, pages, here) {
  const cut = target.indexOf('#');
  const name = (cut < 0 ? target : target.slice(0, cut)).trim();
  const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
  const page = name === '' ? here : pages.find((p) => p.keys.has(name.toLowerCase()));
  if (!page) return null;
  if (heading === '') return { page, anchor: '' };
  const lower = heading.toLowerCase();
  const anchor = page.anchors.find((a) => a.toLowerCase() === lower) ?? page.anchors.find((a) => a.toLowerCase() === slug(heading));
  return anchor === undefined ? null : { page, anchor };
}

/**
 * (target) => href or null: `hrefOf(page)` is the address of a page's output (null: none);
 * a #heading is added to it, and a heading in `here` itself is the #anchor alone.
 */
export function wikiResolver(pages, here, hrefOf) {
  return (target) => {
    const hit = typeof target === 'string' ? wikiTarget(target.trim(), pages, here) : null;
    if (!hit) return null;
    const frag = hit.anchor === '' ? '' : `#${encodeURIComponent(hit.anchor)}`;
    if (hit.page === here && frag !== '') return frag;
    const href = hrefOf(hit.page);
    return href === null ? null : href + frag;
  };
}

const escAttr = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const UNRESOLVED = /^<span data-wikilink="([^"]*)" class="bp-wikilink bp-wikilink--unresolved">/;

/** The React renderer's `wikilink` option for `resolve`: a matched wikilink's span becomes an <a>, its words kept. */
export const htmlWikilink = (resolve) => (node, html) => {
  const href = resolve(node.target);
  if (typeof href !== 'string' || !UNRESOLVED.test(html) || !html.endsWith('</span>')) return html;
  return html.replace(UNRESOLVED, `<a href="${escAttr(href)}" data-wikilink="$1" class="bp-wikilink">`).slice(0, -'</span>'.length) + '</a>';
};

/** A path made an address: each part of it encoded, joined by /. */
export const pathHref = (parts) => parts.map(encodeURIComponent).join('/');

/** stderr lines for each wikilink in `doc` that names no doc in `pages`, with the nearest real one. */
export const unmatchedLines = (name, file, doc, pages) =>
  missingWikilinks(file, doc, pages).missing.map((m) => `${name}: ${m.path}: ${shown(m.href)} names no doc, left as written${m.near === undefined ? '' : `; did you mean ${shown(m.near)}?`}\n`);
