// SPDX-License-Identifier: Apache-2.0
// The blocks MCP tool. tools.js lists this file as the tool blocks, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { clip } from '../section.js';
import { blockDetail, hasType, listBlocks, loadCatalog } from '../catalog.js';
import { LOCAL, bad, result } from '../tool-kit.js';

export const order = 80;
export const help = 'list the block types, or describe one';
export const flow = 'spec/blocks.schema.json + goldens/blocks/ (read at startup)';
export const readme = '| `blocks` | optional `type` (a block type or alias) | no `type`: `{ blocks: [{ type, description }], aliases: [{ type, aliasOf, sets }] }`, the description being the tier and the type\'s own fields (the spec has no prose); with one: `{ type, aliasOf?, sets?, tier, fields: [{ name, type, required, enum?, minimum?, maximum?, description? }], example }`, `aliasOf` and `sets` only for an alias (`h2` gives `aliasOf: \'heading\'`, `sets: { level: 2 }`), `example` the golden input or `null` |';

const catalog = loadCatalog();

export const schema = {
  annotations: LOCAL,
  description: "The block types a PortableDoc can hold, read from the synced spec. No argument: every type with its tier and its own fields, plus the aliases. { type }: that type's fields (type, required, enum and limits where the spec has them) and the golden example block.",
  inputSchema: {
    type: 'object',
    properties: { type: { type: 'string', description: 'A block type or alias, such as callout or h2' } },
    required: [],
    additionalProperties: false,
  },
};

export function handler(args) {
  if (Object.hasOwn(args, 'type') && typeof args.type !== 'string') throw bad('type must be a string');
  if (catalog.error) return result({ error: catalog.error }, true, 'blocks');
  if (!Object.hasOwn(args, 'type')) return result(listBlocks(catalog), false, 'blocks');
  if (!hasType(catalog, args.type)) throw bad(`no block type ${JSON.stringify(clip(args.type))}; call blocks with no argument for the list`);
  return result(blockDetail(catalog, args.type), false, 'blocks');
}
