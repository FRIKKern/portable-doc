// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format html --standalone --print`: the page prints (or saves as PDF) as a
// document, not a long web page. A cover from the doc's title, meta.author and meta.date; a page break
// before each heading of the break level; no break inside a table, code block or figure; page numbers
// from @page counters; each external link's address after its words. All of it under @media print, and
// the cover hidden on screen, so the page reads on screen as without --print. Inline <style> only, which
// the page's Content-Security-Policy already allows (style-src 'unsafe-inline'); no script is added.

import { outline } from './commands/outline.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const metaOf = (doc) => (isMap(doc) && isMap(doc.meta) ? doc.meta : {});
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
// A meta value as one line: a string, a { name } or a list of either, joined with commas.
const one = (v) => (typeof v === 'string' ? v : isMap(v) && typeof v.name === 'string' ? v.name : '').replace(/\s+/g, ' ').trim();
const metaText = (v) => (Array.isArray(v) ? v.map(one).filter(Boolean).join(', ') : one(v));

/** The level a page break goes before: the doc's top heading level (1 to 6), else 2. */
export function topLevel(doc) {
  let top = 0;
  for (const { level } of outline(blocksOf(doc))) if (Number.isInteger(level) && level >= 1 && level <= 6 && (!top || level < top)) top = level;
  return top || 2;
}

/** The cover: hidden on screen, the first printed page. The title, then meta.author and meta.date when given. */
export function printCover(doc, title) {
  const meta = metaOf(doc);
  const lines = [`<p class="pd-print-title">${esc(title)}</p>`];
  const author = metaText(meta.author);
  const date = metaText(meta.date);
  if (author) lines.push(`<p class="pd-print-author">${esc(author)}</p>`);
  if (date) lines.push(`<p class="pd-print-date"><time>${esc(date)}</time></p>`);
  return `<header class="pd-print-cover">\n${lines.join('\n')}\n</header>\n`;
}

/** The print stylesheet, breaking before each heading of `level` (1 to 6). */
export const printCss = (level) => `.pd-print-cover { display: none; }
@media print {
  @page { margin: 2cm 2cm 2.5cm; @bottom-center { content: counter(page) " / " counter(pages); font-size: 9pt; } }
  @page :first { @bottom-center { content: none; } }
  body { padding: 0; }
  main { max-width: none; }
  .pd-print-cover { display: flex; flex-direction: column; justify-content: center; min-height: 80vh; text-align: center; break-after: page; }
  .pd-print-title { font-size: 2.4em; font-weight: 700; margin: 0 0 1em; }
  .pd-print-author, .pd-print-date { margin: 0.25em 0; }
  main h${level} { break-before: page; }
  main h1, main h2, main h3, main h4, main h5, main h6 { break-after: avoid; }
  main table, main pre, main figure { break-inside: avoid; }
  main a[href^="http:"]::after, main a[href^="https:"]::after { content: " (" attr(href) ")"; font-size: 0.85em; overflow-wrap: anywhere; }
}
`;

/** { css, cover } for standalonePage's `print`. */
export const printParts = (doc, title, level = topLevel(doc)) => ({ css: printCss(level), cover: printCover(doc, title) });
