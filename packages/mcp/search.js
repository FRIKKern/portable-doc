// SPDX-License-Identifier: Apache-2.0
// The search tool: the heading sections of the docs sent that best answer a query, ranked as portable-doc search ranks them.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { createIndex, fold, queryWords, sectionsOf } from '../cli/search-index.js';
import { clip } from '../cli/section.js';
import { MAX_NEAR, nearWords } from '../cli/near-words.js';

export const MAX_SEARCH_DOCS = 20;
export const MAX_RESULTS = 50;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

export const searchTool = (DOC, annotations) => ({
  name: 'search',
  annotations,
  description:
    `Rank the heading sections of 1 to ${MAX_SEARCH_DOCS} PortableDocs by how well they answer a query, as portable-doc search --json does for the same docs written as files named name: ` +
    'BM25 over folded words, a word in the heading counting three times, common English and Norwegian words left out. ' +
    'Gives { results: [{ name, heading, anchor, path, score, snippet }] }, best first: anchor the section\'s #anchor as get and render with headingIds take it, path the heading\'s JSON pointer (heading, anchor and path null for the blocks before the first heading), ' +
    'snippet its best block\'s text around the first matched word, each matched word as **word**. ' +
    `At most limit results (default 10, at most ${MAX_RESULTS}). No hit gives results [] and near, the closest words the docs hold, as find does. A blank query or one of only common words is InvalidParams.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_SEARCH_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The name results give for this doc, such as guide.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to search, in order; a tie keeps this order',
      },
      query: { type: 'string', minLength: 1, description: 'The question or words to rank by, such as install on windows' },
      limit: { type: 'integer', minimum: 1, maximum: MAX_RESULTS, default: 10, description: 'At most this many sections' },
    },
    required: ['docs', 'query'],
    additionalProperties: false,
  },
});

/**
 * The search reply for `args`, each doc checked by `checkDoc(doc, name)`: { results: [{ name, heading, anchor, path, score, snippet }] },
 * with near, up to MAX_NEAR of the docs' words closest to the query's, when nothing matched and some are close.
 */
export function searchReply(args, checkDoc) {
  const { docs, query } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_SEARCH_DOCS) throw bad(`docs must be an array of 1 to ${MAX_SEARCH_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${JSON.stringify(clip(key))}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(entry.name))} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
  if (typeof query !== 'string') throw bad('query must be a string');
  if (query.trim() === '') throw bad('query must hold a word, not only whitespace');
  const wanted = queryWords(query);
  if (!wanted.length) throw bad(`query ${JSON.stringify(clip(query))} holds only common words such as "the" or "og"; give a word to rank by`);
  const limit = Object.hasOwn(args, 'limit') ? args.limit : 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) throw bad(`limit must be a whole number from 1 to ${MAX_RESULTS}`);
  const index = createIndex();
  for (const { name, doc } of docs) index.add(name, blocksOf(doc));
  const results = index.search(query, { limit }).map((r) => ({ name: r.file, heading: r.heading, anchor: r.anchor, path: r.path, score: r.score, snippet: r.snippet }));
  if (results.length) return { results };
  const texts = docs.flatMap(({ doc }) => sectionsOf(blocksOf(doc)).flatMap((s) => [...(s.heading === null ? [] : [s.heading]), ...s.blocks.map((b) => b.text)]).map(fold));
  const near = [...new Set(wanted.flatMap((word) => nearWords(texts, word)))].slice(0, MAX_NEAR);
  return near.length ? { results, near } : { results };
}
