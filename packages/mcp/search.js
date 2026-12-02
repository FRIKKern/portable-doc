// SPDX-License-Identifier: Apache-2.0
// The search tool: the heading sections of several docs ranked by how well they answer a query, as portable-doc search ranks files.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { createIndex, fold, queryWords, sectionsOf } from '../cli/search-index.js';
import { MAX_NEAR, nearWords } from './near-words.js';
import { clip } from './section.js';

export const MAX_SEARCH_DOCS = 20;
export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 50;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

export const searchTool = (DOC, annotations) => ({
  name: 'search',
  annotations,
  description:
    `Rank the heading sections of 1 to ${MAX_SEARCH_DOCS} PortableDocs by how well they answer a query, as portable-doc search --json ranks the same docs written as files named name, so an agent reads the section that answers best instead of every find hit. ` +
    'Each doc is split at its headings, nested ones too, and each section scored by BM25 over its words: a word in the heading counts three times, case and accents fold (cafe finds Café), and common English and Norwegian words such as how, the and og are left out. ' +
    `Gives { results: [{ name, heading, anchor, path, score, snippet }] }, best first, at most limit (default ${DEFAULT_LIMIT}, at most ${MAX_LIMIT}): name the doc's name, anchor the section's #anchor that section and get take, path the heading's JSON pointer (heading, anchor and path null for the blocks before the first heading), snippet one line around the first matched word with each matched word as **word**. ` +
    'No section holding a word gives results [] and near, the words the docs hold closest to the query\'s, as find gives them. A blank query, or one of only common words, is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_SEARCH_DOCS,
        items: { type: 'object', properties: { name: { type: 'string', minLength: 1, description: 'the name results give for this doc, such as start.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
        description: 'The docs to search, each { name, doc }',
      },
      query: { type: 'string', minLength: 1, description: 'The words to rank by, such as install on windows' },
      limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT, description: 'the most sections to give, as portable-doc search --limit' },
    },
    required: ['docs', 'query'],
    additionalProperties: false,
  },
});

/** Up to MAX_NEAR words of the docs closest to any word of `wanted`, in the order of the query's words. */
function nearOf(docs, wanted) {
  const texts = docs.flatMap(({ doc }) => sectionsOf(blocksOf(doc)).flatMap((s) => [s.heading ?? '', ...s.blocks.map((b) => b.text)]).filter(Boolean).map(fold));
  const near = new Set();
  for (const word of wanted) for (const term of nearWords(texts, word)) if (near.size < MAX_NEAR) near.add(term);
  return [...near];
}

/** The search reply for `args`, each doc checked by `checkDoc(doc, name)`: { results, near? }. */
export function searchReply(args, checkDoc) {
  if (!Array.isArray(args.docs)) throw bad('docs must be an array of { name, doc }');
  if (args.docs.length < 1 || args.docs.length > MAX_SEARCH_DOCS) throw bad(`docs must hold 1 to ${MAX_SEARCH_DOCS} entries, got ${args.docs.length}`);
  args.docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    const extra = Object.keys(entry).find((k) => k !== 'name' && k !== 'doc');
    if (extra !== undefined) throw bad(`docs[${i}] takes no key ${JSON.stringify(clip(extra))}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    if (!Object.hasOwn(entry, 'doc')) throw bad(`docs[${i}] needs doc`);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
  if (typeof args.query !== 'string') throw bad('query must be a string');
  if (args.query.trim() === '') throw bad('query must hold a word, not only whitespace');
  const wanted = queryWords(args.query);
  if (!wanted.length) throw bad(`query ${JSON.stringify(clip(args.query))} holds only common words such as "the" or "og"; give a word to rank by`);
  const limit = Object.hasOwn(args, 'limit') ? args.limit : DEFAULT_LIMIT;
  if (!(Number.isInteger(limit) && limit >= 1 && limit <= MAX_LIMIT)) throw bad(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
  const index = createIndex();
  for (const { name, doc } of args.docs) index.add(name, blocksOf(doc));
  const results = index.search(args.query, { limit }).map(({ file, heading, anchor, path, score, snippet }) => ({ name: file, heading, anchor, path, score, snippet }));
  if (results.length) return { results };
  const near = nearOf(args.docs, wanted);
  return near.length ? { results, near } : { results };
}
