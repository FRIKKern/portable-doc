// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format html --standalone --print`: the page prints (or saves as PDF) as a
// document, not one long web page. A cover from the doc's title, meta.author and meta.date, a page
// break before each heading of the break level or higher, no break inside a table, code block or
// figure, page numbers in the page margin, and each web link's address after its words. All of it
// sits under @media print, and the cover is hidden on screen, so the screen page is as without --print.
// It is inline CSS like the page's other styles, which the page's policy (style-src) already allows.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const metaOf = (doc) => (doc !== null && typeof doc === 'object' && !Array.isArray(doc) && doc.meta !== null && typeof doc.meta === 'object' && !Array.isArray(doc.meta) ? doc.meta : {});

// meta.author as words: a string, or a list of strings joined with commas; '' when it is neither.
const authorOf = (author) => {
  if (typeof author === 'string') return author.trim();
  if (Array.isArray(author)) return author.filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim()).join(', ');
  return '';
};

/** The cover's markup: the title, then meta.author and meta.date when the doc has them. Hidden on screen. */
export function printCover(doc, title) {
  const meta = metaOf(doc);
  const author = authorOf(meta.author);
  const date = typeof meta.date === 'string' ? meta.date.trim() : '';
  return [
    '<header class="pd-cover">',
    `<p class="pd-cover-title">${esc(title)}</p>`,
    ...(author ? [`<p class="pd-cover-author">${esc(author)}</p>`] : []),
    ...(date ? [`<p class="pd-cover-date"><time>${esc(date)}</time></p>`] : []),
    '</header>',
  ].join('\n');
}

/** The print rules alone, each indented two spaces, for a media block: what --print applies on paper and --theme print on screen too. */
export function printRules(breakAt = 2) {
  const heads = Array.from({ length: breakAt }, (_, i) => `main h${i + 1}`).join(', ');
  return `  body { padding: 0; background: #fff; color: #000; }
  main { max-width: none; }
  .pd-cover { display: flex; flex-direction: column; justify-content: center; min-height: 80vh; text-align: center; break-after: page; page-break-after: always; }
  .pd-cover-title { font-size: 2.4em; font-weight: 700; margin: 0 0 1em; }
  .pd-cover-author, .pd-cover-date { font-size: 1.2em; margin: 0.25em 0; }
  ${heads} { break-before: page; page-break-before: always; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
  table, pre, figure { break-inside: avoid; page-break-inside: avoid; }
  a[href^="http://"]::after, a[href^="https://"]::after { content: " (" attr(href) ")"; font-size: 0.85em; overflow-wrap: anywhere; }`;
}

/** The print stylesheet: a page break before each heading of level 1 to `breakAt` (2 unless given). */
export function printStyle(breakAt = 2) {
  return `@media screen {
  .pd-cover { display: none; }
}
@page {
  margin: 2cm 2cm 2.5cm;
  @bottom-center { content: counter(page) " / " counter(pages); font-size: 9pt; }
}
@page :first {
  @bottom-center { content: none; }
}
@media print {
${printRules(breakAt)}
}`;
}
