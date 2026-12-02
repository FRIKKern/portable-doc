// SPDX-License-Identifier: Apache-2.0
// The get MCP tool. tools.js lists this file as the tool get, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { clip } from '../section.js';
import { getBlock } from '../../cli/commands/get.js';
import { anchorKeys, byAnchor } from '../../cli/anchor-key.js';
import { closest } from '../../cli/shared.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 140;
export const help = 'read one block by its JSON pointer, id or heading anchor';
export const flow = 'packages/cli/commands/get.js getBlock, then a heading anchor ─► { block, path }';
export const readme = '| `get` | `doc`, `key` (a block\'s JSON pointer such as `/blocks/3/blocks/1`, as `find`, `outline` and `links` give it, else a block id, else a heading\'s anchor in a page link such as `install` or `#install`) | `{ block, path }`: the one block, nested ones too (in a section, a callout\'s body, a tab), as the doc holds it, and its JSON pointer, what `portable-doc get` prints, so an agent reads the block a path names without fetching the whole doc again; a `key` that names no block is `InvalidParams`, with `Did you mean` the closest path, id or anchor within two edits; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Read one block of a PortableDoc, nested ones too, as portable-doc get does, so a block that find, outline or links named is read without the whole doc. ' +
    "key is the block's JSON pointer such as /blocks/3/blocks/1, else a block id, else a heading's anchor in a page link such as install or #install. " +
    'Gives { block, path }: the block as the doc holds it and its JSON pointer. A key that names no block is InvalidParams, naming the closest path, id or anchor within two edits.',
  inputSchema: { type: 'object', properties: { doc: DOC, key: { type: 'string', minLength: 1, description: 'A JSON pointer such as /blocks/3/blocks/1, a block id, or a heading anchor such as #install' } }, required: ['doc', 'key'], additionalProperties: false },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const { key } = args;
  if (typeof key !== 'string' || key === '') throw bad('key must be a JSON pointer such as /blocks/3/blocks/1, a block id or a heading anchor');
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  let found = getBlock(blocks, key); // As portable-doc get: a pointer, then an id, then a heading's anchor.
  if (!found.block && !key.startsWith('/')) found = byAnchor(blocks, key) ?? (key.startsWith('#') ? { near: closest(key, anchorKeys(blocks)) } : found);
  if (found.block) return result({ block: found.block, path: found.path }, false, 'get');
  const what = key.startsWith('/') ? 'no block at' : key.startsWith('#') ? 'no heading with anchor' : 'no block with id';
  throw bad(`${what} ${JSON.stringify(clip(key))}${found.near === undefined ? '' : `; Did you mean ${JSON.stringify(clip(found.near))}?`}`);
}
