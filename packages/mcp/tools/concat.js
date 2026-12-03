// SPDX-License-Identifier: Apache-2.0
// The concat MCP tool. tools.js lists this file as the tool concat, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_DOCS, MIN_DOCS, concat } from '../concat.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';
import { concatTag } from '../concat-tag.js';

export const order = 170;
export const help = 'join docs into one, renaming ids that would repeat';
export const flow = 'concat.js: blocks in order, repeated ids renamed, own #links follow ─► { doc, renamed, relinked }';
export const readme = '| `concat` | `docs` (2 to 20 docs) | `{ doc, renamed: [{ from, to, path }], relinked: [{ from, to, path }] }`: one doc with every doc\'s blocks in order, copied, and the first doc\'s `title` and `meta` kept; each block id, nested blocks too (in a list item, a slot, a section), that an earlier block already uses becomes `id-2`, `id-3` and so on, the first not used anywhere in the doc, so the result passes `validate` where an `append-block` of a copied block would fail with `duplicate_block_id`; `renamed` lists each one, `path` the JSON pointer of its new id; a doc\'s own `#id` links to a block of its renamed (link marks, link nodes, action hrefs) become `#id-2` and are listed in `relinked`, `path` the JSON pointer of the link\'s block, while other docs\' links are left as they were; fewer than 2 or more than 20 docs is `InvalidParams`, and so is a `docs` entry that is not a doc, naming its index; with `tag` (a tag without its #) `docs` are `{ name, doc }` entries and the reply is `{ doc, parts, renamed: [{ name, from, to, path }], relinked }`, the topic doc `merge --by-tag` builds from files of those names: each doc whose `meta.tags` hold the tag, in the given order (`by_date`: oldest first by `meta.date` or `meta.published`, undated last), with `sections` each other doc\'s top-level sections whose heading holds the #tag, each under an h2 of its title linking back to `./name`, after a paragraph naming the tag and the number of parts, titled the tag, ids deduplicated and #links kept; `parts` names the docs used, in order; a tag no doc carries gives `doc: null` and a `message`; `sections` and `by_date` do nothing without `tag` |';

export const schema = {
  annotations: LOCAL,
  description:
    `Join ${MIN_DOCS} to ${MAX_DOCS} PortableDocs into one: their blocks in order, the first doc's title and meta kept. ` +
    'Each block id, nested blocks too, that an earlier block already uses is renamed with -2, -3 and so on, so the joined doc passes validate where copying blocks in with apply_ops would fail on a duplicate id. ' +
    'Gives { doc, renamed: [{ from, to, path }] }, path the JSON pointer of the renamed id in doc. A docs entry that is not a doc is InvalidParams naming its index. ' +
    'With tag, docs are { name, doc } entries and the reply is the topic doc merge --by-tag builds: each doc whose meta.tags hold the tag (with sections, each other doc\'s top-level sections whose heading holds the #tag), ' +
    'each under a heading linking back to ./name, after a paragraph naming the tag; { doc, parts, renamed, relinked }, or doc null and a message when no doc carries the tag.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: { type: 'array', minItems: MIN_DOCS, maxItems: MAX_DOCS, items: DOC, description: 'The docs to join, in order; with tag, { name, doc } entries, name a relative file name such as guides/billing.json' },
      tag: { type: 'string', description: 'Build the topic doc of this tag, without its #, as merge --by-tag does, from the docs carrying it' },
      sections: { type: 'boolean', description: 'With tag, also take each top-level section whose heading holds the #tag, from docs not taken whole' },
      by_date: { type: 'boolean', description: 'With tag, put the parts oldest first by meta.date or meta.published, undated ones last' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  if (!Array.isArray(args.docs)) throw bad('docs must be an array of docs');
  if (args.docs.length < MIN_DOCS || args.docs.length > MAX_DOCS) throw bad(`docs must hold ${MIN_DOCS} to ${MAX_DOCS} docs, got ${args.docs.length}`);
  // sections and by_date are read always, and do nothing without tag.
  const { tag, sections, by_date: byDate } = args;
  if (tag !== undefined) return result(concatTag(args.docs, tag, size, { sections: sections === true, byDate: byDate === true }), false, 'concat');
  args.docs.forEach((doc, i) => checkDoc(doc, size, `docs[${i}]`));
  return result(concat(args.docs), false, 'concat');
}
