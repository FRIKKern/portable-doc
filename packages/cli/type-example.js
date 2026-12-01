// SPDX-License-Identifier: Apache-2.0
// `portable-doc types <type> --example`: the smallest block of a type, its required fields
// filled with plain values, checked against validate before it is handed out.

import { blockSchema, validate } from '@portable-doc/validate';

const DEFS = blockSchema.definitions ?? {};
const BLOCKS = DEFS.blocks ?? {};
const ALIASES = DEFS.aliases ?? {};
const INLINE = '#/definitions/inline';
const MAX_NEST = 8;
const NONE = Symbol('none');

function resolve(ref) {
  let node = blockSchema;
  for (const key of ref.slice(1).split('/').filter(Boolean)) node = node?.[key];
  return node;
}

/** A plain value for one schema node, or NONE when it cannot be built simply. */
function value(node, name, nest) {
  if (!node || nest > MAX_NEST) return NONE;
  if (node.$ref === INLINE) return { type: 'text', value: name };
  if (node.$ref === '#') return { type: 'paragraph', text: name };
  if (node.$ref) return value(resolve(node.$ref), name, nest + 1);
  if (Object.hasOwn(node, 'const')) return node.const;
  if (node.enum) return node.enum.length ? node.enum[0] : NONE;
  if (node.anyOf) {
    for (const branch of node.anyOf) {
      const v = value(branch, name, nest + 1);
      if (v !== NONE) return v;
    }
    return NONE;
  }
  const type = [].concat(node.type ?? 'object')[0];
  if (type === 'string') return name;
  if (type === 'number' || type === 'integer') return node.minimum ?? 0;
  if (type === 'boolean') return false;
  if (type === 'null') return null;
  if (type === 'array') {
    const item = value(node.items ?? { type: 'string' }, name, nest + 1);
    return item === NONE ? NONE : [item];
  }
  if (type === 'object') return fill({}, node, nest);
  return NONE;
}

/** Sets each required field of def on out; NONE when one cannot be built. */
function fill(out, def, nest) {
  for (const field of def.required ?? []) {
    if (Object.hasOwn(out, field)) continue;
    const v = value(def.properties?.[field] ?? {}, field, nest + 1);
    if (v === NONE) return NONE;
    out[field] = v;
  }
  return out;
}

/**
 * The smallest block of typeName (an alias gives the type it stands for, with what it sets),
 * as { block }, or { error } when it cannot be built so that validate passes it.
 * Null when the schema has no such type.
 */
export function example(typeName) {
  const alias = Object.hasOwn(ALIASES, typeName) ? ALIASES[typeName] : null;
  if (!alias && !Object.hasOwn(BLOCKS, typeName)) return null;
  const type = alias ? alias['x-alias-of'] : typeName;
  const def = BLOCKS[type] ?? alias;
  const block = fill({ type, ...(alias?.['x-set'] ?? {}) }, def, 0);
  if (block === NONE) return { error: `no example for ${typeName}: a required field has no plain value` };
  const checked = validate({ blocks: [block] });
  if (!checked.ok) return { error: `no example for ${typeName}: the smallest block fails validate (${checked.errors[0].message})` };
  return { block };
}
