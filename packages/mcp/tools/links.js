// SPDX-License-Identifier: Apache-2.0
// The links MCP tool. tools.js lists this file as the tool links, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { byAddress } from '../../cli/commands/links.js';
import { allLinks } from '../../cli/wikilinks.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 150;
export const help = 'list every link with its words and block path';
export const flow = 'packages/cli/commands/links.js links ─► { links: [{ href, text, path }] }';
export const readme = '| `links` | `doc`, `by_address` (optional, default `false`) | `{ links: [{ href, text, path }] }`, the list `portable-doc links --json` prints: every address in the doc, nested blocks too, in document order, from inline links (a link mark or a link node) and the `href`, `src`, `poster` and `url` of blocks such as an image or a card\'s action; `text` is its words (the link text, an image\'s `alt`, an action\'s `label`) and `path` the JSON pointer of the block that holds it, such as `/blocks/2/slots/action/0`, so a dead or unsafe link is fixed with one `apply_ops` edit to that block; a wikilink is listed as `{ href: \'[[target]]\', text, path, kind: \'wikilink\', target }`; a doc without links gives `{ links: [] }`; `by_address: true` gives `{ addresses: [{ href, count, paths }] }` instead, each distinct address once, most used first (ties: first seen), as `portable-doc links --by-address` groups them, `paths` the JSON pointers using it, so each address is checked once; a `by_address` that is not `true` or `false` is `InvalidParams`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "List every link a PortableDoc holds, nested blocks too, as portable-doc links --json does: inline links (a link mark or a link node) and the href, src, poster and url of blocks such as an image or a card's action. " +
    "Gives { links: [{ href, text, path }] } in document order: href the address, text its words (the link text, an image's alt, an action's label), path the JSON pointer of the block that holds it, such as /blocks/2/slots/action/0. " +
    "A wikilink is listed as href [[target]] with kind 'wikilink' and its target. " +
    'A doc without links gives { links: [] }. Check each address before publishing, then fix a dead or unsafe one with one apply_ops edit to the block at its path. ' +
    'With by_address: true it gives { addresses: [{ href, count, paths }] } instead, as portable-doc links --by-address groups them: each distinct address once, most used first (ties: first seen), paths the JSON pointers using it, so each address is checked once.',
  inputSchema: {
    type: 'object',
    properties: { doc: DOC, by_address: { type: 'boolean', default: false, description: 'true lists each distinct address once with its count and paths' } },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (Object.hasOwn(args, 'by_address') && typeof args.by_address !== 'boolean') throw bad('by_address must be true or false');
  const found = allLinks(Array.isArray(args.doc) ? args.doc : args.doc.blocks);
  if (args.by_address !== true) return result({ links: found }, false, 'links');
  return result({ addresses: byAddress([{ links: found }]).map((g) => ({ href: g.href, count: g.count, paths: g.places.map((p) => p.path) })) }, false, 'links');
}
