// SPDX-License-Identifier: Apache-2.0
// `portable-doc types <type> --example`: the smallest block of a type, its required fields
// filled with plain values, checked by validate before it is handed out.

import { blockSchema, validate } from '@portable-doc/validate';

const BLOCKS = blockSchema.definitions?.blocks ?? {};
const ALIASES = blockSchema.definitions?.aliases ?? {};
const MAX_STEPS = 8; // how many schema nodes deep the builder follows before it gives up

/** The schema node a local $ref names, or undefined. */
function resolve(ref) {
  let node = blockSchema;
  for (const key of ref.slice(1).split('/').filter(Boolean)) node = node?.[key.replaceAll('~1', '/').replaceAll('~0', '~')];
  return node;
}

/** A plain value the node accepts, or undefined when none can be built this way. */
function plain(node, name, nest) {
  if (!node || nest > MAX_STEPS) return undefined;
  if (node.$ref === '#') return { type: 'paragraph' };
  if (node.$ref === '#/definitions/inline') return { type: 'text', value: name };
  if (node.$ref) return plain(resolve(node.$ref), name, nest + 1);
  if (Object.hasOwn(node, 'const')) return node.const;
  if (node.enum) return node.enum[0];
  if (node.anyOf) {
    for (const branch of node.anyOf) {
      const value = plain(branch, name, nest + 1);
      if (value !== undefined) return value;
    }
    return undefined;
  }
  const type = [].concat(node.type ?? [])[0];
  if (type === 'string') return name;
  if (type === 'number') return node.minimum ?? 0;
  if (type === 'integer') return Math.ceil(node.minimum ?? 0);
  if (type === 'boolean') return false;
  if (type === 'null') return null;
  if (type === 'array') {
    if (!node.items) return [];
    const item = plain(node.items, name, nest + 1);
    return item === undefined ? undefined : [item];
  }
  if (type === 'object') return fill({}, node, nest + 1);
  return undefined;
}

/** The object with each required field of the node set, or undefined when one cannot be. */
function fill(out, node, nest) {
  for (const key of node.required ?? []) {
    if (Object.hasOwn(out, key)) continue;
    const value = plain(node.properties?.[key] ?? {}, key, nest);
    if (value === undefined) return undefined;
    out[key] = value;
  }
  return out;
}

/**
 * The smallest block of a type or alias: `{ block }`, or `{ reason }` when no block built
 * from plain values passes validate. An alias gives the type it stands for, with its set values.
 * Null when the schema has no such type or alias.
 */
export function example(typeName) {
  const alias = Object.hasOwn(ALIASES, typeName) ? ALIASES[typeName] : null;
  if (!alias && !Object.hasOwn(BLOCKS, typeName)) return null;
  const type = alias ? alias['x-alias-of'] : typeName;
  const def = BLOCKS[type] ?? alias;
  const block = fill({ type, ...(alias?.['x-set'] ?? {}) }, def, 0);
  if (!block) return { reason: `a required field of ${typeName} has no plain value to fill it with` };
  const result = validate({ blocks: [block] });
  if (!result.ok) return { reason: `the plain example of ${typeName} does not pass validate: ${result.errors[0].code} at ${result.errors[0].path}` };
  return { block };
}
