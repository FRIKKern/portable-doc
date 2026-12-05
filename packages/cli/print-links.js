// SPDX-License-Identifier: Apache-2.0
// A standalone page printed, or saved as PDF, still tells readers where its web links go (render --print-links).
// inline (the default): each http(s) link's address after its words, in small text, by CSS in print only.
// endnotes: each such link gets a superscript number and the page ends with a "Links" list of the numbered
// addresses, one number per address; both are written into the page and hidden on screen.
// none: neither. A #link, or a link whose words already are its address, gets nothing. Long addresses wrap.
// The screen page is as it was, and a page with no web link is byte for byte as before.

export const PRINT_LINK_MODES = ['inline', 'endnotes', 'none'];

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (m, dec, hex, name) => {
  if (name) return NAMED[name.toLowerCase()];
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code <= 0x10ffff ? String.fromCodePoint(code) : m;
});
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// An address as a CSS string: quotes, backslashes, line ends and angle brackets as escapes, so no </style> is written.
const cssString = (s) => `"${s.replace(/[\\"<>\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;
// Words and address compared without the scheme and a trailing slash: "example.com" is the words of https://example.com/.
const bare = (s) => s.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');

const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;

// Each web link in `body`, in order: { end, href, plain }, plain when its words already are its address.
const webLinks = (body) => [...body.matchAll(ANCHOR)].flatMap((m) => {
  const href = decode(m[1].match(/\shref="([^"]*)"/)?.[1] ?? '');
  if (!/^https?:\/\//i.test(href)) return [];
  const words = decode(m[2].replace(/<[^>]*>/g, ''));
  return [{ end: m.index + m[0].length, href, plain: bare(words) === bare(href) }];
});

const INLINE = 'main a[href^="http://" i]::after, main a[href^="https://" i]::after { content: " (" attr(href) ")"; font-size: 0.85em; overflow-wrap: anywhere; }';

const ENDNOTE_STYLE = `@media screen {
  .pd-link-ref, .pd-link-notes { display: none; }
}
@media print {
  .pd-link-ref { font-size: 0.7em; line-height: 0; }
  .pd-link-notes li { overflow-wrap: anywhere; }
}`;

/**
 * The page's print-links parts for `mode` (inline, endnotes or none): `body` as the page shows it, and the
 * stylesheet to add ('' when there is none). Only a body with a web link whose words differ from its address changes.
 */
export function printLinks(body, mode = 'inline') {
  const links = mode === 'none' ? [] : webLinks(body);
  if (!links.some((l) => !l.plain)) return { body, style: '' };
  if (mode === 'inline') {
    // An address whose every link already shows it gets no copy; one link of it with other words prints it on all.
    const worded = new Set(links.filter((l) => !l.plain).map((l) => l.href));
    const quiet = [...new Set(links.filter((l) => !worded.has(l.href)).map((l) => l.href))];
    const rules = [`  ${INLINE}`, ...quiet.map((href) => `  main a[href=${cssString(href)}]::after { content: none; }`)];
    return { body, style: `@media print {\n${rules.join('\n')}\n}` };
  }
  const numbers = new Map();
  let out = '';
  let from = 0;
  for (const l of links.filter((x) => !x.plain)) {
    if (!numbers.has(l.href)) numbers.set(l.href, numbers.size + 1);
    out += `${body.slice(from, l.end)}<sup class="pd-link-ref">${numbers.get(l.href)}</sup>`;
    from = l.end;
  }
  const list = [...numbers.keys()].map((href) => `<li>${esc(href)}</li>`).join('\n');
  out += `${body.slice(from)}<section class="pd-link-notes">\n<h2>Links</h2>\n<ol>\n${list}\n</ol>\n</section>\n`;
  return { body: out, style: ENDNOTE_STYLE };
}
