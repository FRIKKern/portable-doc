// SPDX-License-Identifier: Apache-2.0
// `links --by-domain`: a folder's web links grouped by site, so a team sees how much depends on a domain
// before a vendor moves or a site shuts down. It reads the listing links already made and asks nothing.

import { asked, isWeb } from './links-external.js';

// The site of a web address: its host, lower-cased, a leading www. dropped when `foldWww`; undefined when it does not parse.
export function domainOf(href, foldWww = false) {
  let host;
  try {
    host = new URL(href).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  return foldWww ? host.replace(/^www\./, '') : host;
}

// An address as one page: its #fragment dropped and, when it parses, its host case and default port folded.
const page = (href) => {
  try {
    return new URL(asked(href)).href;
  } catch {
    return asked(href);
  }
};

/**
 * The http(s) links of `places` ([{ file, href }]) grouped by domain: [{ domain, links, addresses, docs }],
 * addresses the distinct addresses with their #fragment dropped, docs the distinct files; most links first,
 * ties by domain name. With `dead` (the addresses --check --external found dead) each row also has dead, the
 * count of its addresses among them. `top` keeps the first N rows.
 */
export function byDomain(places, { foldWww = false, dead, top } = {}) {
  const gone = dead && new Set(dead.map(page));
  const groups = new Map();
  for (const p of places) {
    const domain = isWeb(p.href) ? domainOf(p.href, foldWww) : undefined;
    if (domain === undefined) continue;
    if (!groups.has(domain)) groups.set(domain, { domain, links: 0, addresses: new Set(), docs: new Set() });
    const g = groups.get(domain);
    g.links++;
    g.addresses.add(page(p.href));
    g.docs.add(p.file);
  }
  const rows = Array.from(groups.values(), (g) => ({
    domain: g.domain,
    links: g.links,
    addresses: g.addresses.size,
    docs: g.docs.size,
    ...(gone ? { dead: [...g.addresses].filter((a) => gone.has(a)).length } : {}),
  }));
  rows.sort((a, b) => b.links - a.links || (a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : 0));
  return top === undefined ? rows : rows.slice(0, top);
}

const s = (n, word, plural = 's') => `${n} ${word}${n === 1 ? '' : plural}`;

/** One line a domain: 'docs.example.com  5 links, 3 addresses, 2 docs', ', 1 dead' added when checked. */
export const domainLine = (r) => `${r.domain}  ${s(r.links, 'link')}, ${s(r.addresses, 'address', 'es')}, ${s(r.docs, 'doc')}${r.dead === undefined ? '' : `, ${r.dead} dead`}\n`;
