// SPDX-License-Identifier: Apache-2.0
// The smallest block of a type, to paste into a doc: its required fields only, each with a plain
// value. `portable-doc types <type> --example` prints it. A block validate would refuse is never
// given: when the plain values cannot make one, example() returns null.

import { blockSchema, validate } from '@portable-doc/validate';

const DEFS = blockSchema.definitions ?? {};
const BLOCKS = DEFS.blocks ?? {};
const ALIASES = DEFS.aliases ?? {};
const INLINE = '#/definitions/inline';
const MAX_NEST = 8;
const NONE = Symbol('none');

const resolve = (ref) => {
  if (ref === '#') return blockSchema;
  let node = blockSchema;
  for (const key of ref.replace(/^#\//, '').split('/')) node = node?.[key];
  return node ?? null;
};

/** A plain value for one schema node: the field name, the smallest number, false, the first enum value, one array item. */
function valueOf(node, name, nest) {
  if (!node || nest > MAX_NEST || node.not || node.if || node.allOf) return NONE;
  if (node.$ref === INLINE) return { type: 'text', value: name };
  if (node.$ref === '#') return blockOf('paragraph', nest + 1);
  if (node.$ref) return valueOf(resolve(node.$ref), name, nest + 1);
  if (Object.hasOwn(node, 'const')) return node.const;
  if (node.enum) return node.enum.length ? node.enum[0] : NONE;
  if (node.anyOf) {
    for (const branch of node.anyOf) {
      const value = valueOf(branch, name, nest + 1);
      if (value !== NONE) return value;
    }
    return NONE;
  }
  const type = [].concat(node.type ?? (node.properties ? 'object' : node.items ? 'array' : []))[0];
  if (type === 'string') return name;
  if (type === 'boolean') return false;
  if (type === 'null') return null;
  if (type === 'integer' || type === 'number') {
    const least = Object.hasOwn(node, 'minimum') ? node.minimum : 0;
    const value = type === 'integer' ? Math.ceil(least) : least;
    return Object.hasOwn(node, 'maximum') && value > node.maximum ? NONE : value;
  }
  if (type === 'array') {
    if (!node.items) return [];
    const item = valueOf(node.items, name, nest + 1);
    return item === NONE ? NONE : [item];
  }
  if (type === 'object') return fieldsOf(node, {}, nest);
  return NONE;
}

/** Fill each required field of an object node into out, or NONE when one cannot be filled. */
function fieldsOf(node, out, nest) {
  for (const key of node.required ?? []) {
    if (Object.hasOwn(out, key)) continue;
    const value = valueOf(node.properties?.[key], key, nest + 1);
    if (value === NONE) return NONE;
    out[key] = value;
  }
  return out;
}

function blockOf(type, nest) {
  const alias = Object.hasOwn(ALIASES, type) ? ALIASES[type] : null;
  const name = alias ? alias['x-alias-of'] : type;
  if (!Object.hasOwn(BLOCKS, name)) return NONE;
  const block = { type: name };
  for (const [key, value] of Object.entries(alias?.['x-set'] ?? {})) block[key] = value;
  return fieldsOf(BLOCKS[name], block, nest);
}

/** The smallest block of a type or alias (an alias gives the type it stands for) that validate passes, or null. */
export function example(type) {
  const block = blockOf(type, 0);
  if (block === NONE || !validate({ blocks: [block] }).ok) return null;
  return block;
}
