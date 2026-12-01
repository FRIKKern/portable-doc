// SPDX-License-Identifier: Apache-2.0
// The smallest block of one type that passes validate: `type` plus its required fields,
// each filled with a plain value built from the schema. `portable-doc types <type> --example`.

import { blockSchema, validate } from '@portable-doc/validate';

const BLOCKS = blockSchema.definitions?.blocks ?? {};
const ALIASES = blockSchema.definitions?.aliases ?? {};
const MAX_NEST = 8;
const NONE = Symbol('none');

const INLINE = '#/definitions/inline';

function resolve(ref) {
  let node = blockSchema;
  for (const part of ref.replace(/^#\/?/, '').split('/').filter(Boolean)) {
    node = node?.[part];
    if (node === undefined) return undefined;
  }
  return node;
}

/** A plain value for a schema node, named `name`; NONE when no plain value fits. */
function valueOf(node, name, nest) {
  if (!node || typeof node !== 'object' || nest > MAX_NEST) return NONE;
  if (node.$ref === INLINE) return { type: 'text', text: name };
  if (node.$ref) return valueOf(resolve(node.$ref), name, nest + 1);
  if (Object.hasOwn(node, 'const')) return node.const;
  if (Array.isArray(node.enum) && node.enum.length) return node.enum[0];
  if (Array.isArray(node.anyOf)) {
    for (const branch of node.anyOf) {
      const v = valueOf(branch, name, nest + 1);
      if (v !== NONE) return v;
    }
    return NONE;
  }
  const type = [].concat(node.type ?? [])[0];
  if (type === 'string') return name;
  if (type === 'number') return node.minimum ?? 0;
  if (type === 'integer') return Math.ceil(node.minimum ?? 0);
  if (type === 'boolean') return false;
  if (type === 'null') return null;
  if (type === 'array') {
    if (!node.items) return [];
    const item = valueOf(node.items, name, nest + 1);
    return item === NONE ? NONE : [item];
  }
  if (type === 'object') return objectOf(node, nest + 1);
  return NONE;
}

/** An object with only the node's required fields; NONE when one of them has no plain value. */
function objectOf(node, nest, skip = new Set()) {
  const out = {};
  for (const key of node.required ?? []) {
    if (skip.has(key)) continue;
    const v = valueOf(node.properties?.[key], key, nest);
    if (v === NONE) return NONE;
    out[key] = v;
  }
  return out;
}

/**
 * The smallest block of `typeName` that passes validate, as { block }, or { reason } when it
 * cannot be built from plain values. An alias gives the type it stands for with the values it sets.
 * Returns null for a name that is neither a block type nor an alias.
 */
export function example(typeName) {
  const alias = Object.hasOwn(ALIASES, typeName) ? ALIASES[typeName] : null;
  const type = alias ? alias['x-alias-of'] : typeName;
  if (!Object.hasOwn(BLOCKS, type)) return alias ? { reason: `${typeName} stands for ${type}, which the schema does not define` } : null;
  const fields = objectOf(BLOCKS[type], 0, new Set(['type']));
  if (fields === NONE) return { reason: `a required field of ${type} has no plain value to fill it with` };
  const block = { type, ...fields, ...(alias?.['x-set'] ?? {}) };
  const result = validate({ blocks: [block] });
  if (!result.ok) return { reason: `the plain ${type} block fails validate: ${result.errors[0].message}` };
  return { block };
}
