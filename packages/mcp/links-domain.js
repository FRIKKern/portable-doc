// SPDX-License-Identifier: Apache-2.0
// MCP links with by_domain: the docs' web links grouped by site, with the rows links --by-domain --json
// prints, from its own byDomain. It reads the links the listing makes and fetches nothing.

import { byDomain } from '../cli/links-domains.js';
import { allLinks } from '../cli/wikilinks.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** `entries` ([{ name?, doc }]) as { domains: [{ domain, links, addresses, docs }] }, most links first; a lone doc counts as one doc. */
export function linkDomains(entries, foldWww = false) {
  const places = entries.flatMap((e, i) => allLinks(blocksOf(e.doc)).map((l) => ({ file: e.name ?? `#${i}`, href: l.href })));
  return { domains: byDomain(places, { foldWww }) };
}
