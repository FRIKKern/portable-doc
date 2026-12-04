// SPDX-License-Identifier: Apache-2.0
// The links MCP tool. tools.js lists this file as the tool links, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { byAddress } from '../../cli/commands/links.js';
import { suggestLinks } from '../../cli/links-suggest.js';
import { allLinks } from '../../cli/wikilinks.js';
import { linkDomains } from '../links-domain.js';
import { MAX_LINK_DOCS, checkDocs, linkCheck } from '../links-fix.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 150;
export const help = 'list every link with its words and block path';
export const flow = 'packages/cli/commands/links.js links ─► { links: [{ href, text, path }] }';
export const readme = '| `links` | `doc` or `docs` (entries `{ name, doc }`, with `check`, `by_domain` or `suggest`), `by_address` (optional, default `false`), `by_domain` (optional, default `false`), `fold_www` (optional, with `by_domain`, default `false`), `check` (optional, default `false`: `true` lists each link that resolves to nothing), `fix` (optional, with `check`, default `false`: `true` rewrites each dead link with one clear match), `suggest` (optional, default `false`) | `{ links: [{ href, text, path }] }`, the list `portable-doc links --json` prints: every address in the doc, nested blocks too, in document order, from inline links (a link mark or a link node) and the `href`, `src`, `poster` and `url` of blocks such as an image or a card\'s action; `text` is its words (the link text, an image\'s `alt`, an action\'s `label`) and `path` the JSON pointer of the block that holds it, such as `/blocks/2/slots/action/0`, so a dead or unsafe link is fixed with one `apply_ops` edit to that block; a wikilink is listed as `{ href: \'[[target]]\', text, path, kind: \'wikilink\', target }`; a doc without links gives `{ links: [] }`; `by_address: true` gives `{ addresses: [{ href, count, paths }] }` instead, each distinct address once, most used first (ties: first seen), as `portable-doc links --by-address` groups them, `paths` the JSON pointers using it, so each address is checked once; `by_domain: true` gives `{ domains: [{ domain, links, addresses, docs }] }` instead, as `portable-doc links --by-domain --json` prints for the same docs: each http(s) host, lower-cased, with how many links, distinct addresses (#fragment dropped) and docs use it, most links first (ties by name), `fold_www: true` counting `www.example.org` as `example.org`; nothing is fetched, and `by_domain` with `check` is `InvalidParams`; `suggest: true` gives `{ suggestions: [{ file, path, words, target }] }` instead, as `portable-doc links --suggest --json` prints for the same docs: the first plain-words mention, per doc, of another doc\'s title, `meta.aliases` entry or level 1 or 2 heading, `target` its relative address with the heading\'s anchor, so each can be linked with one `apply_ops` edit (a lone `doc` gives none); a `by_address` that is not `true` or `false` is `InvalidParams`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "List every link a PortableDoc holds, nested blocks too, as portable-doc links --json does: inline links (a link mark or a link node) and the href, src, poster and url of blocks such as an image or a card's action. " +
    "Gives { links: [{ href, text, path }] } in document order: href the address, text its words (the link text, an image's alt, an action's label), path the JSON pointer of the block that holds it, such as /blocks/2/slots/action/0. " +
    "A wikilink is listed as href [[target]] with kind 'wikilink' and its target. " +
    'A doc without links gives { links: [] }. Check each address before publishing, then fix a dead or unsafe one with one apply_ops edit to the block at its path. ' +
    'With by_address: true it gives { addresses: [{ href, count, paths }] } instead, as portable-doc links --by-address groups them: each distinct address once, most used first (ties: first seen), paths the JSON pointers using it, so each address is checked once. ' +
    'With by_domain: true (doc, or docs) it gives { domains: [{ domain, links, addresses, docs }] } instead, as portable-doc links --by-domain --json does: each http(s) host, lower-cased, with how many links, distinct addresses (#fragment dropped) and docs use it, most links first (ties by name), so before a vendor moves or a site shuts down you see how much depends on it; fold_www: true counts www.example.org as example.org. Nothing is fetched; by_domain with check is refused. ' +
    `check: true gives { missing: [{ name, href, path, near }], checked, skipped } instead, as portable-doc links --check --json does: each #anchor that is no heading anchor or block id of its doc, each relative .json address that names no doc sent (or no #anchor in it), and each [[target]] that names no doc's title or file name, near the closest real address within 2 edits or null. Send docs, 1 to ${MAX_LINK_DOCS} { name, doc } entries named by relative .json paths such as guide/setup.json (as graph takes them), instead of doc to check links between them; a lone doc has no name, so its rows have none and its relative addresses are skipped. ` +
    'fix: true (with check) also rewrites each one with exactly one clear match (one nearest within 2 edits, none tied), the #anchor kept when only the doc moved, as portable-doc links --check --fix does, and gives { docs: [{ name, doc }], fixed: [{ name, path, from, to }], left: [{ name, href, path, near }] }, docs only the changed ones (with doc: { doc, fixed, left }); a doc that would no longer validate is left as sent, its rows in left. ' +
    'suggest: true (docs) gives { suggestions: [{ file, path, words, target }] } instead, as portable-doc links --suggest --json does: where a doc names another doc in plain words without linking it (its title, a meta.aliases entry, or a level 1 or 2 heading; two words or more, or one capitalised word of 4 letters or more; whole words, case ignored, longest first; outside headings, code and links), the first mention of each target per doc, target the relative address such as ./api.json#rate-limits. A name held by more than one other doc, or one of the doc\'s own headings, is left; nothing is written. ' +
    'Web addresses (http:, https:, //host), /paths, mailto:, tel:, data: and relative addresses to other files are never checked or fetched; they count as skipped.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_LINK_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json; links resolve against it" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'Instead of doc, with check: the docs whose links are looked up against each other; with by_domain: the docs whose web links are grouped by site; with suggest: the docs whose mentions of each other are found',
      },
      by_address: { type: 'boolean', default: false, description: 'true lists each distinct address once with its count and paths' },
      by_domain: { type: 'boolean', default: false, description: 'true groups the web links by site: each host with its link, address and doc counts' },
      fold_www: { type: 'boolean', default: false, description: 'with by_domain, true counts www.example.org as example.org' },
      check: { type: 'boolean', default: false, description: 'true lists each #anchor, relative .json address or [[target]] that resolves to nothing, with its near match' },
      fix: { type: 'boolean', default: false, description: 'with check, true also rewrites each dead link that has one clear match and gives the changed docs' },
      suggest: { type: 'boolean', default: false, description: "true lists where a doc names another doc's title or heading in plain words, with the link to put there" },
    },
    required: [],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('links needs doc, or docs with check, by_domain or suggest');
  for (const key of ['by_address', 'by_domain', 'fold_www', 'check', 'fix', 'suggest']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  if (args.fix === true && args.check !== true) throw bad('fix works only with check: true');
  if (args.by_domain === true && args.check === true) throw bad('by_domain and check cannot be used together: MCP never checks web addresses');
  if (args.by_domain === true && args.by_address === true) throw bad('by_domain and by_address cannot be used together');
  const other = args.suggest === true && ['check', 'by_domain', 'by_address'].find((k) => args[k] === true);
  if (other) throw bad(`suggest and ${other} cannot be used together`);
  if (many && args.check !== true && args.by_domain !== true && args.suggest !== true) throw bad('docs works only with check: true or by_domain: true, or with suggest: true');
  if (args.by_address === true && args.check === true) throw bad('by_address and check cannot be used together');
  if (many) checkDocs(args.docs, (doc, name) => checkDoc(doc, size, name));
  else checkDoc(args.doc, size);
  if (args.check === true) {
    const out = linkCheck(many ? args.docs : [{ doc: args.doc }], args.fix === true);
    if (args.fix !== true || many) return result(out, false, 'links');
    return result({ doc: out.docs[0]?.doc ?? args.doc, fixed: out.fixed, left: out.left }, false, 'links');
  }
  if (args.suggest === true) return result({ suggestions: suggestLinks(many ? args.docs : []) }, false, 'links');
  if (args.by_domain === true) return result(linkDomains(many ? args.docs : [{ doc: args.doc }], args.fold_www === true), false, 'links');
  const found = allLinks(Array.isArray(args.doc) ? args.doc : args.doc.blocks);
  if (args.by_address !== true) return result({ links: found }, false, 'links');
  return result({ addresses: byAddress([{ links: found }]).map((g) => ({ href: g.href, count: g.count, paths: g.places.map((p) => p.path) })) }, false, 'links');
}
