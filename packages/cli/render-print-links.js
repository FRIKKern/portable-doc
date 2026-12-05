// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format html --standalone --print-links inline|endnotes|none`: a printed or PDF copy
// still tells readers where its web (http, https) links go. inline, the default, prints each address after the
// link's words in small text; endnotes numbers each link with a superscript and lists the addresses, in order,
// in a Links list at the end of the page; none prints nothing. #links, and links whose words already are the
// address, get nothing. All of it is print only: the superscripts and the list are hidden on screen.

export const PRINT_LINKS = ['inline', 'endnotes', 'none'];

const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const wordsOf = (inner) => decode(inner.replace(/<[^>]*>/g, '')).trim();
// Words that are the address, with or without its scheme or a closing slash.
const bare = (words, href) => {
  const plain = (s) => s.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return words === href || plain(words) === plain(href);
};

const LINK = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
const hrefOf = (attrs) => attrs.match(/\shref="(https?:\/\/[^"]*)"/i)?.[1];

/**
 * The page body for `mode`: inline marks links whose words are their address (data-pd-bare-link) so no address
 * is printed twice; endnotes adds a superscript number after each other web link and a print-only Links list
 * at the end, one number per address. `count` is the page's web links; none leaves the body as it is.
 */
export function printLinks(html, mode = 'inline') {
  if (mode === 'none') return { html, count: 0 };
  const numbers = new Map();
  let count = 0;
  const body = html.replace(LINK, (whole, attrs, inner) => {
    const href = hrefOf(attrs);
    if (href === undefined) return whole;
    count += 1;
    if (bare(wordsOf(inner), decode(href))) return `<a${attrs} data-pd-bare-link>${inner}</a>`;
    if (mode !== 'endnotes') return whole;
    if (!numbers.has(href)) numbers.set(href, numbers.size + 1);
    return `${whole}<sup class="pd-link-ref">${numbers.get(href)}</sup>`;
  });
  if (mode !== 'endnotes' || numbers.size === 0) return { html: body, count };
  const items = [...numbers.keys()].map((href) => `<li>${href}</li>`).join('\n');
  return { html: `${body}\n<section class="pd-print-links" aria-label="Links">\n<h2>Links</h2>\n<ol>\n${items}\n</ol>\n</section>`, count };
}

/** The stylesheet for `mode`; screen styles stay as they were. --print's own address rule is overridden by main's. */
export function printLinksStyle(mode = 'inline') {
  const web = 'main a[href^="http://"]::after, main a[href^="https://"]::after';
  if (mode === 'none') return `@media print { ${web} { content: none; } }`;
  if (mode === 'endnotes') {
    return `@media screen { .pd-link-ref, .pd-print-links { display: none; } }
@media print { ${web} { content: none; } .pd-link-ref { font-size: 0.75em; } .pd-print-links li { overflow-wrap: anywhere; } }`;
  }
  return `@media print {
  ${web} { content: " (" attr(href) ")"; font-size: 0.85em; overflow-wrap: anywhere; }
  main a[data-pd-bare-link]::after { content: none; }
}`;
}
