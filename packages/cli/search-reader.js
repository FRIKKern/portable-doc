// SPDX-License-Identifier: Apache-2.0
// @portable-doc/cli/search-reader: answers a query against the JSON `portable-doc index` writes, with the
// ranking and snippets `portable-doc search` gives. It imports only search-rank.js, which imports nothing, so a browser loads both as they are.

import { rank } from './search-rank.js';

/** What `portable-doc index` writes as format, and the version of its shape this reader reads. */
export const INDEX_FORMAT = 'portable-doc-search';
export const INDEX_VERSION = 1;

/**
 * The index `portable-doc index` wrote (its JSON text or the parsed value) as { docs, sections, search(query, { limit }) }:
 * search gives what `portable-doc search --json` gives on the same docs, each row with the doc's url when the index has one.
 */
export function readIndex(data) {
  const index = typeof data === 'string' ? JSON.parse(data) : data;
  if (index?.format !== INDEX_FORMAT || !Array.isArray(index.docs) || !Array.isArray(index.sections)) throw new Error(`not a ${INDEX_FORMAT} index`);
  if (index.version !== INDEX_VERSION) throw new Error(`a ${INDEX_FORMAT} index of version ${index.version}; this reader reads version ${INDEX_VERSION}`);
  const docFreq = new Map();
  let totalLength = 0;
  const entries = index.sections.map((s) => {
    const doc = index.docs[s.d];
    const tf = new Map(Object.entries(s.t));
    let length = 0;
    for (const [word, n] of tf) {
      length += n;
      docFreq.set(word, (docFreq.get(word) ?? 0) + 1);
    }
    totalLength += length;
    const section = { heading: s.h, anchor: s.a, path: s.p, blocks: s.b.map(([path, text]) => ({ path, text })) };
    return { file: doc.path, ...(doc.url === undefined ? {} : { url: doc.url }), section, tf, length };
  });
  return { docs: index.docs.length, sections: entries.length, search: (query, { limit = 10 } = {}) => rank(entries, docFreq, totalLength, query, limit) };
}
