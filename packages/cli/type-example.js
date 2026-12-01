// SPDX-License-Identifier: Apache-2.0
// The smallest block of one type: only its required fields, filled with plain values,
// so `portable-doc types <type> --example` prints a block a writer can paste and that validates.

import { blockSchema, validate } from '@portable-doc/validate';

const BLOCKS = blockSchema.definitions?.blocks ?? {};
const ALIASES = blockSchema.definitions?.aliases ?? {};
const MAX_NEST = 8;
const INLINE = '#/definitions/inline';

class NoExample extends Error {}

function resolve(ref) {
  if (!ref.startsWith('#/')) throw new NoExample(`it needs a value of ${ref === '#' ? 'a block' : ref}`);
  let node = blockSchema;
  for (const key of ref.slice(2).split('/')) node = node?.[key];
  if (!node) throw new NoExample(`the schema has no ${ref}`);
  return node;
}

/** A plain value that one schema node takes: the field name, the smallest number, false, the first enum value. */
function value(node, name, nest) {
  if (nest > MAX_NEST) throw new NoExample(`its required fields nest deeper than ${MAX_NEST}`);
  if (node.$ref === INLINE) return { type: 'text', text: name };
  if (node.$ref) return value(resolve(node.$ref), name, nest + 1);
  if (Object.hasOwn(node, 'const')) return node.const;
  if (node.enum) return node.enum[0];
  if (node.anyOf) return value(node.anyOf[0], name, nest + 1);
  const type = [].concat(node.type ?? [])[0];
  if (type === 'string') return name;
  if (type === 'boolean') return false;
  if (type === 'null') return null;
  if (type === 'number' || type === 'integer') {
    const least = node.minimum ?? Math.min(0, node.maximum ?? 0);
    return type === 'integer' ? Math.ceil(least) : least;
  }
  if (type === 'array') return node.items ? [value(node.items, name, nest + 1)] : [];
  if (type === 'object') return fields(node, nest + 1);
  throw new NoExample(`${name} has no JSON type to fill`);
}

function fields(node, nest) {
  const out = {};
  for (const key of node.required ?? []) out[key] = value(node.properties?.[key] ?? {}, key, nest);
  return out;
}

/**
 * The smallest block of a type or alias: { block } when it validates, { reason } when it cannot be
 * built or would fail validate, or null when the schema has no such type. An alias gives its type.
 */
export function example(typeName) {
  const alias = Object.hasOwn(ALIASES, typeName) ? ALIASES[typeName] : null;
  const type = alias ? alias['x-alias-of'] : typeName;
  if (!Object.hasOwn(BLOCKS, type)) return null;
  let block;
  try {
    block = { type, ...fields(BLOCKS[type], 0), ...(alias?.['x-set'] ?? {}) };
    block.type = type;
  } catch (e) {
    if (e instanceof NoExample) return { reason: e.message };
    throw e;
  }
  const result = validate({ blocks: [block] });
  if (!result.ok) return { reason: `the plain values fail validate (${result.errors[0].code} at ${result.errors[0].path})` };
  return { block };
}
