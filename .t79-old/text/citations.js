// SPDX-License-Identifier: Apache-2.0
// citeDoc: a doc's [@key] citations (inline code, as the Markdown import keeps Pandoc's) as numbered or
// author–year references, each linked to its entry, and a References section of the cited entries at
// the end, from a references doc whose block ids are the keys (as fromBibtex writes one). It runs once
// before any writer and makes only text, link, heading and paragraph nodes, so every format writes and
// escapes them as its own. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { inlineText } from './inline.js';
import { numberText } from './number-text.js';

// A citation as the import writes it, and each `;` part of it: a prefix, - for the year alone, @key and
// a suffix such as ", p. 4". The key's characters are check's (packages/cli/citations.js).
const CITE = /^\[([^[\]\n]*)\]$/;
const ITEM = /^((?:.*?\s)?)(-?)@([\p{L}\p{N}_](?:[\p{L}\p{N}_:.#$%&+?<>~/-]*[\p{L}\p{N}_])?)(.*)$/su;
// No citation is longer; a longer code span is code.
const MAX_CITE = 2000;
// An entry's opening "Authors (year)", as fromBibtex writes it.
const HEAD = /^(?:(.{1,200}?) )?\(([^()]{1,32})\)/s;
// Unknown keys named, at most; the rest are counted.
const MAX_MISSING = 100;
// Where the schema puts nested blocks: these keys, every slot of `slots`, and `children` of the types below.
const BLOCK_KEYS = new Set(['blocks', 'columns', 'child', 'steps', 'tabs']);
const CHILD_BLOCKS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list', 'expandable', 'terminal']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const step = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const text = (value) => ({ type: 'text', value });

/** A citation's parts, [{ prefix, bare, key, suffix }], or null when `value` is not one. */
export function parseCitation(value) {
  const m = typeof value === 'string' && value.length <= MAX_CITE ? CITE.exec(value.trim()) : null;
  if (!m) return null;
  const items = [];
  for (const part of m[1].split(';')) {
    const i = ITEM.exec(part.trim());
    if (!i) return null;
    items.push({ prefix: i[1], bare: i[2] === '-', key: i[3], suffix: i[4] });
  }
  return items;
}

/**
 * `v` with each citation node in inline content replaced by `cite(node, path)`'s nodes, and each block
 * with a string id handed to `block(node)`. `mode` says what `v` sits in: blocks, a slots map, or inline.
 */
function walk(v, mode, depth, path, hooks) {
  if (depth >= MAX_VALUE_DEPTH) return v;
  if (Array.isArray(v)) {
    if (mode !== 'inline') return v.map((x, i) => walk(x, mode, depth + 1, `${path}/${i}`, hooks));
    return v.flatMap((x, i) => {
      const items = isMap(x) && x.type === 'code' && hooks.cite ? parseCitation(x.value) : null;
      return items ? hooks.cite(x, items, path) : [walk(x, mode, depth + 1, `${path}/${i}`, hooks)];
    });
  }
  if (!isMap(v)) return v;
  if (mode === 'blocks' && typeof v.id === 'string' && v.id !== '') hooks.block(v);
  const inner = (k) => {
    if (mode === 'slots') return 'blocks';
    if (mode === 'inline') return 'inline';
    if (k === 'slots') return 'slots';
    return BLOCK_KEYS.has(k) || (k === 'children' && (typeof v.type !== 'string' || CHILD_BLOCKS.has(v.type))) ? 'blocks' : 'inline';
  };
  // fromEntries, so a "__proto__" key stays a key.
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, inner(k), depth + 1, `${path}/${step(k)}`, hooks)]));
}

const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** The references doc's entries by key: its content, and the author and year its words open with. */
function entriesOf(references) {
  const entries = new Map();
  walk(blocksOf(references), 'blocks', 0, '/blocks', {
    block: (b) => {
      if (entries.has(b.id)) return;
      const content = Array.isArray(b.content) ? b.content : Array.isArray(b.children) ? b.children : [text(b.id)];
      const words = inlineText(content).trim();
      const [, who = '', year = ''] = HEAD.exec(words.slice(0, 300)) ?? [];
      entries.set(b.id, { content, who: who.trim(), year: year.trim(), sort: `${fold(words)}\u0000${b.id}` });
    },
  });
  return entries;
}

/**
 * The doc with its [@key] citations as references from `references` (a doc whose block ids are the
 * keys), as { doc, keys, missing, more }. `style` 'numeric' numbers each key by its first use, [1] and
 * [2, 1]; 'author-year' writes (Knuth 1984; Lamport 1994). [-@key] is the year alone. Each label links to
 * its entry under a References heading added at the end: the cited entries, by number or sorted. A
 * citation naming a key `references` has not is kept as written, its key in `missing` ({ key, path },
 * once a key, at most 100; `more` counts the rest). `keys` holds each key cited and found.
 */
export function citeDoc(doc, references, { style = 'numeric' } = {}) {
  if (style !== 'numeric' && style !== 'author-year') throw new TypeError("citeDoc: style must be 'numeric' or 'author-year'");
  const entries = entriesOf(references);
  const order = new Map();
  const links = new Map();
  const ids = new Set();
  const missing = [];
  const unknown = new Set();
  const cite = (node, items, path) => {
    const lost = items.filter((it) => !entries.has(it.key));
    for (const { key } of lost) {
      if (!unknown.has(key) && unknown.size < MAX_MISSING) missing.push({ key, path });
      unknown.add(key);
    }
    if (lost.length) return [node];
    const parts = items.flatMap(({ prefix, bare, key, suffix }, i) => {
      if (!order.has(key)) order.set(key, order.size + 1);
      const { who, year } = entries.get(key);
      const label = style === 'numeric' ? (bare && year) || numberText(order.get(key)) : (bare ? year || who : [who, year].filter(Boolean).join(' ')) || key;
      const link = { type: 'link', href: '', children: [text(label)] };
      if (!links.has(key)) links.set(key, []);
      links.get(key).push(link);
      const sep = i === 0 ? '' : style === 'numeric' ? ', ' : '; ';
      return [text(`${sep}${prefix}`), link, text(suffix)].filter((n) => n.type === 'link' || n.value !== '');
    });
    if (style === 'numeric' && items.every((it) => it.bare && entries.get(it.key).year)) return parts;
    return [text(style === 'numeric' ? '[' : '('), ...parts, text(style === 'numeric' ? ']' : ')')];
  };
  const blocks = walk(blocksOf(doc), 'blocks', 0, '/blocks', { block: (b) => ids.add(b.id), cite });
  if (!order.size) return { doc, keys: new Set(), missing, more: Math.max(0, unknown.size - MAX_MISSING) };
  // Each entry's anchor: ref-<key>, or ref-<n> for a key no address can hold; a doc's own id is never reused.
  const anchor = (key, n) => {
    const base = /^[\p{L}\p{N}_:.-]+$/u.test(key) ? `ref-${key}` : `ref-${numberText(n)}`;
    let id = base;
    for (let k = 2; ids.has(id); k++) id = `${base}-${numberText(k)}`;
    ids.add(id);
    return id;
  };
  const cited = [...order.keys()];
  if (style === 'author-year') cited.sort((a, b) => (entries.get(a).sort < entries.get(b).sort ? -1 : 1));
  const section = [{ type: 'heading', level: 2, content: [text('References')] }];
  for (const key of cited) {
    const id = anchor(key, order.get(key));
    for (const link of links.get(key)) link.href = `#${id}`;
    const lead = style === 'numeric' ? [text(`[${numberText(order.get(key))}] `)] : [];
    section.push({ type: 'paragraph', id, content: [...lead, ...entries.get(key).content] });
  }
  const out = [...blocks, ...section];
  return { doc: Array.isArray(doc) ? out : { ...doc, blocks: out }, keys: new Set(cited), missing, more: Math.max(0, unknown.size - MAX_MISSING) };
}
