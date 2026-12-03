// SPDX-License-Identifier: Apache-2.0
// A doc's tags, for anything that reads them across a folder (portable-doc lsp's tag completion and hover):
// each string in meta.tags and the name of each {type: "tag"} node or mark in its blocks, and the key two
// tags share when they differ only by case, a plural s or a hyphen.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const nameOf = (v) => (typeof v.name === 'string' ? v.name : isMap(v.attrs) && typeof v.attrs.name === 'string' ? v.attrs.name : undefined);

/** A tag's near-duplicate key: case folded, hyphens out and a plural s off each part. */
export const similarKey = (tag) =>
  tag
    .toLowerCase()
    .split('/')
    .map((p) => p.replace(/-/g, '').replace(/(.)s$/, '$1'))
    .join('/');

/** The tags `doc` uses, each once, trimmed: meta.tags first, then its tag nodes in order. */
export function docTags(doc) {
  const tags = new Set();
  const add = (t) => typeof t === 'string' && t.trim() !== '' && tags.add(t.trim());
  if (isMap(doc) && isMap(doc.meta) && Array.isArray(doc.meta.tags)) doc.meta.tags.forEach(add);
  const walk = (v, depth) => {
    if (depth >= MAX_VALUE_DEPTH || v === null || typeof v !== 'object') return;
    if (isMap(v) && v.type === 'tag') add(nameOf(v));
    for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x, depth + 1);
  };
  walk(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : null, 0);
  return [...tags];
}
