// SPDX-License-Identifier: Apache-2.0
// Reads the search index `portable-doc index` writes and answers a query on it with the ranking and
// snippets `portable-doc search` gives. It imports only search-words.js, so a browser loads it as is:
//   const index = readIndex(await (await fetch('/search.json')).json());
//   index.search('install windows', { limit: 5 }); // [{ file, url?, heading, anchor, path, score, snippet, blocks }]

import { rank } from './search-words.js';

/** What the index file says it is; a reader of another version refuses it. */
export const INDEX_FORMAT = 'portable-doc-search';
export const INDEX_VERSION = 1;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The parsed index file as { search(query, { limit = 10 }) }; throws when it is not a version this reader knows. */
export function readIndex(data) {
  if (!isMap(data) || data.format !== INDEX_FORMAT) throw new Error(`not a ${INDEX_FORMAT} index`);
  if (data.version !== INDEX_VERSION) throw new Error(`index version ${String(data.version)}; this reader reads version ${INDEX_VERSION}`);
  const docFreq = new Map();
  let totalLength = 0;
  const entries = data.sections.map(([doc, heading, anchor, path, blocks, terms]) => {
    const tf = new Map(Object.entries(terms));
    let length = 0;
    for (const [word, n] of tf) {
      length += n;
      docFreq.set(word, (docFreq.get(word) ?? 0) + 1);
    }
    totalLength += length;
    const { file, url } = data.docs[doc];
    return { file, url, section: { heading, anchor, path, blocks: blocks.map(([at, text]) => ({ path: at, text })) }, tf, length };
  });
  return { search: (query, { limit = 10 } = {}) => rank(entries, docFreq, totalLength, query, limit) };
}
