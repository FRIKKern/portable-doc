// SPDX-License-Identifier: Apache-2.0
// The concat MCP tool. tools.js lists this file as the tool concat, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_DOCS, MIN_DOCS, concat } from '../concat.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 170;
export const help = 'join docs into one, renaming ids that would repeat';
export const flow = 'concat.js: blocks in order, repeated ids renamed, own #links follow ─► { doc, renamed, relinked }';
export const readme = '| `concat` | `docs` (2 to 20 docs) | `{ doc, renamed: [{ from, to, path }], relinked: [{ from, to, path }] }`: one doc with every doc\'s blocks in order, copied, and the first doc\'s `title` and `meta` kept; each block id, nested blocks too (in a list item, a slot, a section), that an earlier block already uses becomes `id-2`, `id-3` and so on, the first not used anywhere in the doc, so the result passes `validate` where an `append-block` of a copied block would fail with `duplicate_block_id`; `renamed` lists each one, `path` the JSON pointer of its new id; a doc\'s own `#id` links to a block of its renamed (link marks, link nodes, action hrefs) become `#id-2` and are listed in `relinked`, `path` the JSON pointer of the link\'s block, while other docs\' links are left as they were; fewer than 2 or more than 20 docs is `InvalidParams`, and so is a `docs` entry that is not a doc, naming its index |';

export const schema = {
  annotations: LOCAL,
  description:
    `Join ${MIN_DOCS} to ${MAX_DOCS} PortableDocs into one: their blocks in order, the first doc's title and meta kept. ` +
    'Each block id, nested blocks too, that an earlier block already uses is renamed with -2, -3 and so on, so the joined doc passes validate where copying blocks in with apply_ops would fail on a duplicate id. ' +
    'Gives { doc, renamed: [{ from, to, path }] }, path the JSON pointer of the renamed id in doc. A docs entry that is not a doc is InvalidParams naming its index.',
  inputSchema: {
    type: 'object',
    properties: { docs: { type: 'array', minItems: MIN_DOCS, maxItems: MAX_DOCS, items: DOC, description: 'The docs to join, in order' } },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  if (!Array.isArray(args.docs)) throw bad('docs must be an array of docs');
  if (args.docs.length < MIN_DOCS || args.docs.length > MAX_DOCS) throw bad(`docs must hold ${MIN_DOCS} to ${MAX_DOCS} docs, got ${args.docs.length}`);
  args.docs.forEach((doc, i) => checkDoc(doc, size, `docs[${i}]`));
  return result(concat(args.docs), false, 'concat');
}
