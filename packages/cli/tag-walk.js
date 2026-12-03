// SPDX-License-Identifier: Apache-2.0
// A doc's tags, one list for whatever counts them (the language server's tag completion and hover, lsp-tags.js):
// each string in meta.tags and the name of each { "type": "tag" } node in its blocks, trimmed, each once.
// similarKey(tag) is the key that tags differing only in case, spaces, - or _, or a plural s share.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';

/** The tags `doc` uses, from meta.tags and tag nodes, each once; none for a value that is not a doc. */
export function docTags(doc) {
  const tags = new Set();
  const add = (t) => typeof t === 'string' && t.trim() !== '' && tags.add(t.trim());
  if (doc && typeof doc === 'object' && !Array.isArray(doc) && Array.isArray(doc.meta?.tags)) doc.meta.tags.forEach(add);
  const walk = (v, depth) => {
    if (depth >= MAX_VALUE_DEPTH || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    if (v.type === 'tag') add(v.name);
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(Array.isArray(doc) ? doc : doc?.blocks, 0);
  return [...tags];
}

/** The key similar tags share: lower case, no spaces, - or _, and no plural s (ops, Ops and op agree). */
export const similarKey = (tag) => tag.toLowerCase().replace(/[\s_-]+/g, '').replace(/([^s])s$/, '$1');
