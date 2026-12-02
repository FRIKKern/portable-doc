// SPDX-License-Identifier: Apache-2.0
// render --wikilinks and book: each [[target]] that names a doc, as links --check matches it, becomes a link
// to that doc's output; one that names none stays as written and is listed with did-you-mean.

import { matchWikilink, missingWikilinks } from './wikilinks.js';
import { shown } from './words.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * `file`'s wikilink resolver among `pages` (wikiPages): a target to `address(page.file)` plus #anchor, or null
 * when no doc matches. [[#install]] in `file` itself is #install. The anchor is percent-encoded.
 */
export const wikiResolver = (file, pages, address) => (target) => {
  const m = typeof target === 'string' ? matchWikilink(target, file, pages) : {};
  if (m.page === undefined) return null;
  const hash = m.anchor === '' ? '' : `#${encodeURIComponent(m.anchor)}`;
  return m.page.file === file && hash !== '' ? hash : `${address(m.page.file)}${hash}`;
};

/** The React renderer's `wikilink` option for `resolve`: a matched wikilink as <a class="bp-wikilink">, its words kept. */
export const wikiHtml = (resolve) => (node, html) => {
  const target = typeof node.target === 'string' ? node.target : node.attrs !== null && typeof node.attrs === 'object' ? node.attrs.target : undefined;
  const href = resolve(target);
  if (href === null) return html;
  return `<a href="${esc(href)}" class="bp-wikilink">${html.replace(/^<span[^>]*>/, '').replace(/<\/span>$/, '')}</a>`;
};

/** A stderr line for each wikilink of `doc` that names no doc in `pages`, with did-you-mean. */
export const wikiMisses = (name, file, doc, pages) =>
  missingWikilinks(file, doc, pages)
    .missing.map((m) => `${name}: ${shown(m.href)} at ${shown(m.path)} matches no doc or heading; left as written${m.near === undefined ? '' : `; did you mean ${shown(m.near)}?`}\n`)
    .join('');
