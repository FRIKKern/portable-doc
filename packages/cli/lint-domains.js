// SPDX-License-Identifier: Apache-2.0
// link-domain: with portable-doc.json's lint.domains, the sites docs may link to, each http or https address
// (a link, an image's src, an embed's url, a card's action) on any other host is named with the closest
// allowed one. Relative links, #anchors and mailto are never flagged, and nothing is fetched. Nothing
// Node-only, so the playground bundles it.

import { distance } from './closest.js';
import { links } from './link-list.js';

// An http or https address's authority: what comes before its first /, ? or #.
const WEB = /^https?:\/\/([^/?#]*)/i;

/** The host of an http or https address, lower case, with any user, port and trailing dot left off; null for any other address. */
export function hostOf(href) {
  const m = WEB.exec(href.trim());
  if (!m) return null;
  const host = m[1].replace(/^[^@]*@/, '').replace(/:\d*$/, '').replace(/\.$/, '').toLowerCase();
  return host === '' ? null : host;
}

// An allowed entry without its leading *., lower case.
const baseOf = (entry) => entry.toLowerCase().replace(/^\*\./, '');

/** Is `host` allowed by `domains`: equal to an entry, or under one written with a leading *. (*.example.org: example.org and docs.example.org). */
export function isAllowedHost(host, domains) {
  return domains.some((entry) => {
    const base = baseOf(entry);
    return host === base || (entry.startsWith('*.') && host.endsWith(`.${base}`));
  });
}

/** The allowed entry nearest `host` by edits, as written; a tie goes to the first. */
export function closestDomain(host, domains) {
  let best = domains[0];
  for (const entry of domains) if (distance(host, baseOf(entry)) < distance(host, baseOf(best))) best = entry;
  return best;
}

const listed = (domains) => Array.isArray(domains) && domains.length > 0;

/** link-domain's problems in `blocks`, with `domains` the allowed hosts (none when unset): { rule, path, message }, in document order. */
export function domainProblems(blocks, domains, show = String) {
  if (!listed(domains)) return [];
  const out = [];
  for (const l of links(blocks)) {
    const host = hostOf(l.href);
    if (host === null || isAllowedHost(host, domains)) continue;
    out.push({ rule: 'link-domain', path: l.path, message: `the address ${show(l.href)} goes to ${show(host)}, not in lint.domains; the closest allowed is ${show(closestDomain(host, domains))}: link there, or add the site to lint.domains` });
  }
  return out;
}
