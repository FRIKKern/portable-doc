// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format html --standalone --print`: the page prints (or saves as PDF) as a
// document, not one long web page. A cover from the doc's title, meta.author and meta.date, a page
// break before each heading of the break level or higher, no break inside a table, a figure or a code
// block of 30 lines or fewer (longer ones break across pages), long code lines wrapped, not cut at the
// margin, a running header (the title and the current h2) and "page n of m" in the page margins,
// and each web link's address after its words. All of it sits under @media print, and the cover is hidden on screen, so the screen page is as without --print.
// It is inline CSS like the page's other styles, which the page's policy (style-src) already allows.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const metaOf = (doc) => (doc !== null && typeof doc === 'object' && !Array.isArray(doc) && doc.meta !== null && typeof doc.meta === 'object' && !Array.isArray(doc.meta) ? doc.meta : {});

// meta.author as words: a string, or a list of strings joined with commas; '' when it is neither.
const authorOf = (author) => {
  if (typeof author === 'string') return author.trim();
  if (Array.isArray(author)) return author.filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim()).join(', ');
  return '';
};

// A code block this many lines or fewer is kept on one printed page; a longer one breaks across pages.
export const SHORT_CODE_LINES = 30;

/** The page's code blocks with `pd-code-short` added to each of SHORT_CODE_LINES lines or fewer. */
export function markShortCode(html) {
  return html.replace(/<pre class="bp-codeblock"([^>]*)>([\s\S]*?)<\/pre>/g, (whole, rest, body) => {
    const lines = body.replace(/\n$/, '').split('\n').length;
    return lines <= SHORT_CODE_LINES ? `<pre class="bp-codeblock pd-code-short"${rest}>${body}</pre>` : whole;
  });
}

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

// A --print-header or --print-footer template: short words with {title}, {section}, {page}, {pages} and {date}.
const PLACES = ['title', 'section', 'page', 'pages', 'date'];
const MAX_TEMPLATE = 200;

/** The usage error a --print-header or --print-footer template makes, or null. */
export function printTemplateError(flag, template) {
  if (template === undefined) return null;
  if (template.length > MAX_TEMPLATE) return `${flag} takes at most ${MAX_TEMPLATE} characters`;
  const unknown = [...template.matchAll(/\{([^{}]*)\}/g)].find((m) => !PLACES.includes(m[1]));
  return unknown ? `${flag} knows {title}, {section}, {page}, {pages} and {date}, not {${unknown[1]}}` : null;
}

// Words as a CSS string; quotes, backslashes, line ends and angle brackets as escapes, so no </style> is written.
const cssString = (s) => `"${String(s).replace(/[\\"<>\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;

// A template as a CSS content value: words as strings, {section} the h2 last met, {page} and {pages} counters.
const contentOf = (template, values) => {
  const parts = template.split(/(\{(?:title|section|page|pages|date)\})/).filter(Boolean).map((part) => {
    if (part === '{section}') return 'string(section)';
    if (part === '{page}') return 'counter(page)';
    if (part === '{pages}') return 'counter(pages)';
    if (part === '{title}' || part === '{date}') return cssString(values[part.slice(1, -1)]);
    return cssString(part);
  });
  return parts.length ? parts.join(' ') : 'none';
};

/** The running header and footer: the title left and section right on top, "page n of m" below, unless templates say else. */
function pageBoxes({ title = '', date = '', header, footer } = {}) {
  const values = { title, date };
  const box = (name, template) => `  @${name} { content: ${contentOf(template, values)}; font-size: 9pt; color: #555; }`;
  const top = header === undefined ? [box('top-left', '{title}'), box('top-right', '{section}')] : [box('top-center', header)];
  return [...top, box('bottom-center', footer ?? 'page {page} of {pages}')].join('\n');
}

/**
 * The print stylesheet: a page break before each heading of level 1 to `breakAt` (2 unless given), and
 * page margins with a running header and footer from `page` ({ title, date, header, footer }). Browsers
 * without CSS paged media print the page without them; the cover page has neither.
 */
export function printStyle(breakAt = 2, page = {}) {
  const heads = Array.from({ length: breakAt }, (_, i) => `main h${i + 1}`).join(', ');
  return `@media screen {
  .pd-cover { display: none; }
}
@page {
  margin: 2.5cm 2cm;
${pageBoxes(page)}
}
@page :first {
  @top-left { content: none; }
  @top-center { content: none; }
  @top-right { content: none; }
  @bottom-center { content: none; }
}
@media print {
  body { padding: 0; background: #fff; color: #000; }
  main { max-width: none; }
  .pd-cover { display: flex; flex-direction: column; justify-content: center; min-height: 80vh; text-align: center; break-after: page; page-break-after: always; }
  .pd-cover-title { font-size: 2.4em; font-weight: 700; margin: 0 0 1em; }
  .pd-cover-author, .pd-cover-date { font-size: 1.2em; margin: 0.25em 0; }
  ${heads} { break-before: page; page-break-before: always; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
  main h2 { string-set: section content(text); }
  table, pre, figure { break-inside: avoid; page-break-inside: avoid; }
  main pre:not(.pd-code-short) { break-inside: auto; page-break-inside: auto; }
  pre, pre code { white-space: pre-wrap !important; overflow-wrap: anywhere; }
  pre { overflow: visible !important; }
  p, li { orphans: 3; widows: 3; }
  a[href^="http://"]::after, a[href^="https://"]::after { content: " (" attr(href) ")"; font-size: 0.85em; overflow-wrap: anywhere; }
}`;
}
