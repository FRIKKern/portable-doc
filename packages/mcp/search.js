// The search tool: the heading sections of a few docs that best answer a query, ranked as portable-doc search ranks them.
import { createIndex, fold, queryWords, sectionsOf } from '../cli/search-index.js';
import { nearWords } from './near-words.js';

export const MAX_SEARCH_DOCS = 20;
export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 50;

const DOC = { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] };
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

export const SEARCH_TOOL = {
  name: 'search',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  description:
    'Rank the heading sections of 1 to 20 PortableDocs by how well they answer a query, best first, as portable-doc search --json ranks the same docs written as files named name, so an agent reads the section that answers instead of every doc. ' +
    'BM25 over folded words: a word in the heading counts three times, case and accents fold (cafe finds Café), and common English and Norwegian words such as how, the and og are left out. ' +
    'Gives { results: [{ name, heading, anchor, path, score, snippet }] }: anchor the section\'s #anchor as get and section take it, path the heading\'s JSON pointer (both null for the blocks before the first heading), snippet a line of the best block with the matched words as **word**. ' +
    `At most limit results (default ${DEFAULT_LIMIT}, at most ${MAX_LIMIT}). No hit gives results [] and near, the closest words the docs hold, when some are close. A blank query or one of only common words is InvalidParams.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_SEARCH_DOCS,
        description: 'The docs to search, each with the name the results give it',
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The name of the doc, such as guide/install.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
      },
      query: { type: 'string', minLength: 1, description: 'The words to rank by, such as install on windows' },
      limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: `The most results to give (default ${DEFAULT_LIMIT})` },
    },
    required: ['docs', 'query'],
    additionalProperties: false,
  },
};

/** Up to near-words' few closest words the docs hold for each query word, without repeats. */
function closeWords(entries, wanted) {
  const texts = entries.flatMap(({ doc }) => sectionsOf(blocksOf(doc)).flatMap((s) => [...(s.heading === null ? [] : [s.heading]), ...s.blocks.map((b) => b.text)]).map(fold));
  return [...new Set(wanted.flatMap((word) => nearWords(texts, word)))];
}

/**
 * The search reply for `args`: { results, near? }. `bad(message)` makes the InvalidParams error to throw and
 * `checkDoc(doc, name)` refuses a docs entry's doc that is not a doc, as the other tools refuse theirs.
 */
export function searchDocs(args, bad, checkDoc) {
  const { docs, query } = args;
  if (!Array.isArray(docs)) throw bad('docs must be an array of { name, doc }');
  if (docs.length < 1 || docs.length > MAX_SEARCH_DOCS) throw bad(`docs must hold 1 to ${MAX_SEARCH_DOCS} docs, got ${docs.length}`);
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    const extra = Object.keys(entry).find((key) => key !== 'name' && key !== 'doc');
    if (extra !== undefined) throw bad(`docs[${i}] takes no key ${JSON.stringify(extra.slice(0, 100))}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
  if (typeof query !== 'string') throw bad('query must be a string');
  if (query.trim() === '') throw bad('query must hold a word, not only whitespace');
  const wanted = queryWords(query);
  if (!wanted.length) throw bad('query holds only common words such as "the" or "og"; give a word to rank by');
  const limit = Object.hasOwn(args, 'limit') ? args.limit : DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw bad(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
  const index = createIndex();
  for (const { name, doc } of docs) index.add(name, blocksOf(doc));
  const results = index.search(query, { limit }).map(({ file, heading, anchor, path, score, snippet }) => ({ name: file, heading, anchor, path, score, snippet }));
  if (results.length) return { results };
  const near = closeWords(docs, wanted);
  return near.length ? { results, near } : { results };
}
