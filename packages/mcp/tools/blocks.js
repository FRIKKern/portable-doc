// SPDX-License-Identifier: Apache-2.0
// The blocks MCP tool. tools.js lists this file as the tool blocks, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { listTypes, typeDetail } from '../../cli/commands/types.js';
import { closest } from '../../cli/shared.js';
import { clip } from '../section.js';
import { blockDetail, hasType, listBlocks, loadCatalog } from '../catalog.js';
import { LOCAL, bad, result } from '../tool-kit.js';

export const order = 80;
export const help = 'list the block types, or describe one';
export const flow = 'spec/blocks.schema.json + goldens/blocks/ (read at startup)';
export const readme = '| `blocks` | optional `type` (a block type or alias), or optional `field` (a field name such as `src`: every block type that has it) | no `type`: `{ blocks: [{ type, description }], aliases: [{ type, aliasOf, sets }] }`, the description being the tier and the type\'s own fields (the spec has no prose); with one: `{ type, aliasOf?, sets?, tier, fields: [{ name, type, required, enum?, minimum?, maximum?, description? }], example }`, `aliasOf` and `sets` only for an alias (`h2` gives `aliasOf: \'heading\'`, `sets: { level: 2 }`), `example` the golden input or `null` |';

const catalog = loadCatalog();

export const schema = {
  annotations: LOCAL,
  description:
    "The block types a PortableDoc can hold, read from the synced spec. No argument: every type with its tier and its own fields, plus the aliases. { type }: that type's fields (type, required, enum and limits where the spec has them) and the golden example block. " +
    '{ field }: every block type that has that field, as portable-doc types --field <name> --json lists them: { field, types: [{ type, json_type, required }] }; a field no type has is InvalidParams naming the closest field.',
  inputSchema: {
    type: 'object',
    properties: {
      type: { type: 'string', description: 'A block type or alias, such as callout or h2' },
      field: { type: 'string', description: 'A field name, such as src or caption: list every block type that has it (not with type)' },
    },
    required: [],
    additionalProperties: false,
  },
};

/** Every block type whose schema has field `name`, as `types --field <name> --json` lists them; InvalidParams naming the closest field when none has it. */
function withField(name) {
  const types = listTypes().blocks.map((b) => typeDetail(b.type));
  const rows = types.flatMap((d) => d.fields.filter((f) => f.name === name).map((f) => ({ type: d.type, json_type: f.type, required: f.required })));
  if (rows.length) return { field: name, types: rows };
  const near = closest(name, new Set(types.flatMap((d) => d.fields.map((f) => f.name))));
  throw bad(`no block type has a field ${JSON.stringify(clip(name))}${near === undefined ? '' : `; did you mean ${near}?`}`);
}

export function handler(args) {
  if (Object.hasOwn(args, 'type') && typeof args.type !== 'string') throw bad('type must be a string');
  if (Object.hasOwn(args, 'field')) {
    if (typeof args.field !== 'string') throw bad('field must be a string, a field name such as src');
    if (Object.hasOwn(args, 'type')) throw bad('field lists the types that have it, so give field or type, not both');
    return result(withField(args.field), false, 'blocks');
  }
  if (catalog.error) return result({ error: catalog.error }, true, 'blocks');
  if (!Object.hasOwn(args, 'type')) return result(listBlocks(catalog), false, 'blocks');
  if (!hasType(catalog, args.type)) throw bad(`no block type ${JSON.stringify(clip(args.type))}; call blocks with no argument for the list`);
  return result(blockDetail(catalog, args.type), false, 'blocks');
}
