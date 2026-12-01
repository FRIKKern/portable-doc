// SPDX-License-Identifier: Apache-2.0
// Walks a doc's blocks: each block with its path, and each link with its words. Pure: no I/O,
// so the playground's browser bundle imports it too. The commands print what it finds.

import { MAX_DEPTH, MAX_VALUE_DEPTH, blockSchema } from '@portable-doc/validate';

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

const isLinkMark = (m) => m === 'link' || (isMap(m) && m.type === 'link');

/** A text leaf's link address ('' for a bare link mark), or null when no mark links it. */
export function markHref(n) {
  const m = Array.isArray(n.marks) ? n.marks.find(isLinkMark) : undefined;
  if (m === undefined) return null;
  const href = isMap(m) ? ((isMap(m.attrs) ? m.attrs.href : undefined) ?? m.href) : '';
  return typeof href === 'string' ? href : '';
}

// The fields that hold an address, as @portable-doc/text names them (ADDRESS_KEYS).
const ADDRESS = ['href', 'src', 'poster', 'url'];
const LABEL = ['alt', 'label', 'caption', 'title', 'text', 'name'];

/** The flat text of an inline tree: each leaf's value (or its old name text), children read through. */
function words(v, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map((x) => words(x, depth + 1)).join('');
  if (!isMap(v)) return '';
  if (typeof v.value === 'string') return v.value;
  return typeof v.text === 'string' ? v.text : words(v.children, depth + 1);
}

const hrefOf = (n) => {
  const href = (isMap(n.attrs) ? n.attrs.href : undefined) ?? n.href;
  return typeof href === 'string' ? href : '';
};
const labelOf = (n) => LABEL.map((k) => n[k]).find((v) => typeof v === 'string' && v !== '') ?? '';

/**
 * Every link under `blocks`, in document order, nested blocks too: { href, text, path }, path the
 * block's. A link node is one link; neighbouring text leaves under one link mark are one link.
 */
export function links(blocks) {
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  const out = [];
  eachBlock(blocks, (block, path) => {
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, where, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        let run = null;
        v.forEach((x, i) => {
          if (paths.has(`${where}/${i}`)) return void (run = null);
          const href = isMap(x) && x.type !== 'link' ? markHref(x) : null;
          if (href === null) run = null;
          else if (run !== null && run.href === href) run.text += words(x);
          else out.push((run = { href, text: words(x), path }));
          walk(x, `${where}/${i}`, depth + 1);
        });
        return;
      }
      if (!isMap(v)) return;
      if (v.type === 'link' && v !== block) return void out.push({ href: hrefOf(v), text: words(v.children), path });
      for (const k of ADDRESS) if (typeof v[k] === 'string') out.push({ href: v[k], text: labelOf(v), path });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && !paths.has(`${where}/${at(k)}`)) walk(x, `${where}/${at(k)}`, depth + 1);
    };
    walk(block, path, 0);
  });
  return out.map((l) => ({ ...l, text: l.text.trim() }));
}
