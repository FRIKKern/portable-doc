// SPDX-License-Identifier: Apache-2.0
// The CLI and Barkpark sync build the same whole-doc schema from a block schema.

const BLOCK = 'block';
const BLOCK_REF = `#/definitions/${BLOCK}`;

// The block schema sits under definitions.block; its other definitions move to the top, so
// their refs still resolve, and its "#" refs (a nested block) point at definitions.block.
export const retarget = (node) => {
  if (Array.isArray(node)) return node.map(retarget);
  if (typeof node !== 'object' || node === null) return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) out[key] = key === '$ref' && value === '#' ? BLOCK_REF : retarget(value);
  return out;
};

export function blockDefinitions(blockSchema) {
  const { $schema, $comment, definitions = {}, ...block } = blockSchema;
  if (Object.hasOwn(definitions, BLOCK)) throw new Error(`the block schema already has definitions.${BLOCK}`);
  return { ...retarget(definitions), [BLOCK]: retarget(block) };
}

export function makeDocSchema(blockSchema) {
  const blocks = { type: 'array', description: 'The doc\'s blocks, in order.', items: { $ref: BLOCK_REF } };
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'PortableDoc document',
    description: 'A PortableDoc doc: a blocks array, or an object with a blocks array. Keys beside blocks are free.',
    anyOf: [
      blocks,
      {
        type: 'object',
        required: ['blocks'],
        properties: {
          title: { description: 'The doc\'s title.' },
          meta: { description: 'Facts about the doc, free in shape.' },
          blocks,
        },
      },
    ],
    definitions: blockDefinitions(blockSchema),
  };
}
