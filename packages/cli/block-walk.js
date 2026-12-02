// SPDX-License-Identifier: Apache-2.0
// Walking a doc's blocks and link marks, with no file or process access, so the docs-site
// playground can bundle it for the browser as the commands use it.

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

const stepOnce = (nodes, key) =>
  open(
    nodes.flatMap((n) => {
      if (n === BLOCK) return [];
      if (typeof key === 'number') return isMap(n.items) ? [n.items] : [];
      if (isMap(n.properties) && Object.hasOwn(n.properties, key)) return [n.properties[key]];
      return isMap(n.additionalProperties) ? [n.additionalProperties] : [];
    }),
  );

// step's answer depends only on the nodes and the key (any index reads items), so it is kept: eachBlock
// asks the same few questions for every block of a long doc. A node's first KEPT keys are kept, so a
// doc's own map keys cannot grow it without end.
const KEPT = 256;
const INDEX = Symbol('index');
const STEPS = new WeakMap();
function step(nodes, key) {
  let known = STEPS.get(nodes);
  if (!known) STEPS.set(nodes, (known = new Map()));
  const name = typeof key === 'number' ? INDEX : key;
  let next = known.get(name);
  if (next === undefined) {
    next = stepOnce(nodes, key);
    if (known.size < KEPT) known.set(name, next);
  }
  return next;
}
// Each block type's schema nodes, opened once.
const ROOTS = new Map([...DEFINITIONS].map(([type, def]) => [type, open([def])]));

/** Each block under `blocks`, in document order, nested ones too (where the schema says blocks sit): visit(block, path, depth), depth 0 for a top block. */
export function eachBlock(blocks, visit) {
  const block = (b, path, depth) => {
    if (!isMap(b) || typeof b.type !== 'string' || depth >= MAX_DEPTH) return;
    visit(b, path, depth);
    const root = ROOTS.get(b.type);
    if (root) for (const [k, v] of Object.entries(b)) value(v, step(root, k), `${path}/${at(k)}`, depth);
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

/** A heading's level: h1–h6 by name, else a whole number or digit string 1 to 6, else 2, as the text renderer reads it. */
export function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

const isLinkMark = (m) => m === 'link' || (isMap(m) && m.type === 'link');

/** A text leaf's link address ('' for a bare link mark), or null when no mark links it. */
export function markHref(n) {
  const m = Array.isArray(n.marks) ? n.marks.find(isLinkMark) : undefined;
  if (m === undefined) return null;
  const href = isMap(m) ? ((isMap(m.attrs) ? m.attrs.href : undefined) ?? m.href) : '';
  return typeof href === 'string' ? href : '';
}

// Each block type's own fields, and the fields every type has (id, role…), which say nothing about which it is.
const TYPE_FIELDS = blockSchema.properties.type.enum.filter((name) => blockSchema.definitions.blocks[name]).map((name) => [name, new Set(Object.keys(blockSchema.definitions.blocks[name].properties ?? {}))]);
const SHARED = [...TYPE_FIELDS[0][1]].filter((key) => TYPE_FIELDS.every(([, fields]) => fields.has(key)));

/** The one block type whose fields hold every key of `block` with the fewest extra fields; undefined on none or a tie. */
export function guessType(block) {
  if (!isMap(block)) return undefined;
  const keys = Object.keys(block).filter((key) => key !== 'type' && !SHARED.includes(key));
  if (!keys.length) return undefined;
  const fits = TYPE_FIELDS.filter(([, fields]) => keys.every((key) => fields.has(key))).sort((a, b) => a[1].size - b[1].size);
  return fits.length === 1 || (fits.length > 1 && fits[0][1].size < fits[1][1].size) ? fits[0][0] : undefined;
}
