// SPDX-License-Identifier: Apache-2.0
// Each block of a doc, nested ones too, where the schema says blocks sit. No Node imports, so the
// playground bundles it with the stats the CLI prints.

import { MAX_DEPTH, blockSchema } from '@portable-doc/validate';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const resolve = (ref) => ref.slice(1).split('/').filter(Boolean).reduce((n, k) => (isMap(n) ? n[k] : undefined), blockSchema);
// Each block type's schema, aliases included: where the schema says its blocks sit.
const DEFINITIONS = new Map();
for (const rule of blockSchema.allOf ?? []) {
  const type = rule?.if?.properties?.type?.const;
  if (typeof type === 'string' && typeof rule?.then?.$ref === 'string') DEFINITIONS.set(type, resolve(rule.then.$ref));
}
const BLOCK = Symbol('block');

/** The schema nodes `nodes` stand for, refs and anyOf/oneOf/allOf opened; BLOCK where a ref is a block. */
function open(nodes) {
  const out = [];
  const stack = [...nodes];
  while (stack.length) {
    const n = stack.pop();
    if (!isMap(n)) continue;
    if (n.$ref === '#') out.push(BLOCK);
    else if (typeof n.$ref === 'string') {
      if (n.$ref !== '#/definitions/inline') stack.push(resolve(n.$ref));
    } else {
      out.push(n);
      for (const k of ['anyOf', 'oneOf', 'allOf']) if (Array.isArray(n[k])) for (const c of n[k]) stack.push(c);
    }
  }
  return out;
}

// One JSON Pointer step: ~ and / escaped.
const at = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

const step = (nodes, key) =>
  open(
    nodes.flatMap((n) => {
      if (n === BLOCK) return [];
      if (typeof key === 'number') return isMap(n.items) ? [n.items] : [];
      if (isMap(n.properties) && Object.hasOwn(n.properties, key)) return [n.properties[key]];
      return isMap(n.additionalProperties) ? [n.additionalProperties] : [];
    }),
  );

/** Each block under `blocks`, in document order, nested ones too (where the schema says blocks sit): visit(block, path, depth), depth 0 for a top block. */
export function eachBlock(blocks, visit) {
  const block = (b, path, depth) => {
    if (!isMap(b) || typeof b.type !== 'string' || depth >= MAX_DEPTH) return;
    visit(b, path, depth);
    const def = DEFINITIONS.get(b.type);
    if (def) for (const [k, v] of Object.entries(b)) value(v, step(open([def]), k), `${path}/${at(k)}`, depth);
  };
  const value = (v, nodes, path, depth) => {
    if (!nodes.length) return;
    if (nodes.includes(BLOCK)) return block(v, path, depth + 1);
    if (Array.isArray(v)) v.forEach((x, i) => value(x, step(nodes, i), `${path}/${i}`, depth));
    else if (isMap(v)) for (const [k, x] of Object.entries(v)) value(x, step(nodes, k), `${path}/${at(k)}`, depth);
  };
  if (Array.isArray(blocks)) blocks.forEach((b, i) => block(b, `/blocks/${i}`, 0));
}

/** Is `b` a heading: type heading, or h1 to h6. */
export const isHeading = (b) => b.type === 'heading' || /^h[1-6]$/.test(b.type);
