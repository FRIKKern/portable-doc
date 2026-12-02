// The search tool: the heading sections of several docs that best answer a few words, as portable-doc search ranks them.
import { STOP_WORDS, createIndex, fold, queryWords, sectionsOf } from '../cli/search-index.js';
import { MAX_NEAR, nearWords } from './near-words.js';

export const MAX_DOCS = 20;
// portable-doc search's own --limit default, and the most one reply gives.
export const LIMIT = 10;
export const MAX_LIMIT = 50;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

export const SEARCH = {
  name: 'search',
  description:
    `Rank the heading sections of 1 to ${MAX_DOCS} PortableDocs by how well they answer query, as portable-doc search --json does for the same docs written as files named name, so an agent holding several docs reads only the sections that answer. ` +
    'Each doc is split at its headings, nested ones too, and each section scored by BM25 over its words: a word in the heading counts three times, case and accents fold (cafe finds Café, ø reads as o), and common English and Norwegian words such as how, the and og are left out. ' +
    `Gives { results: [{ name, heading, anchor, path, score, snippet }] }, best first, at most limit (default ${LIMIT}, at most ${MAX_LIMIT}): name the docs entry's name, heading the section's words (null for the blocks before a doc's first heading), ` +
    "anchor its #anchor, which section and get take, path the heading's JSON pointer, and snippet the words around the first match with each matched word as **word**. " +
    'No section holding a word gives results [] and near, the words the docs hold closest to the query\'s, left out when none is close. A blank query or one of only common words is InvalidParams, and so is a docs entry that is not { name, doc }, naming its index.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, description: 'What results call this doc, such as its file name' },
            doc: { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] },
          },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to search, each with its name',
      },
      query: { type: 'string', description: 'The words to rank the sections by' },
      limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, default: LIMIT, description: 'the most sections to give, as portable-doc search --limit' },
    },
    required: ['docs', 'query'],
    additionalProperties: false,
  },
};

/** Up to MAX_NEAR words the `docs` hold, closest to the query's words, first word first; stop words left out. */
function near(docs, wanted) {
  const texts = docs.flatMap((d) => sectionsOf(blocksOf(d.doc)).flatMap((s) => [...(s.heading === null ? [] : [s.heading]), ...s.blocks.map((b) => b.text)])).map(fold);
  const out = [];
  for (const word of wanted) {
    for (const term of nearWords(texts, word)) if (!out.includes(term) && !STOP_WORDS.has(term)) out.push(term);
    if (out.length >= MAX_NEAR) break;
  }
  return out.slice(0, MAX_NEAR);
}

/** The search reply; bad makes an InvalidParams, result the reply it sends, checkDoc(doc, name) refuses a doc that is not one. */
export function searchTool(args, bad, result, checkDoc) {
  if (!Array.isArray(args.docs)) throw bad('docs must be an array of { name, doc }');
  if (args.docs.length < 1 || args.docs.length > MAX_DOCS) throw bad(`docs must hold 1 to ${MAX_DOCS} entries, got ${args.docs.length}`);
  args.docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be { name, doc }`);
    const extra = Object.keys(entry).find((k) => k !== 'name' && k !== 'doc');
    if (extra !== undefined) throw bad(`docs[${i}] takes only name and doc, not ${JSON.stringify(extra.slice(0, 40))}`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
  if (typeof args.query !== 'string') throw bad('query must be a string');
  if (args.query.trim() === '') throw bad('query must hold a word, not only whitespace');
  const wanted = queryWords(args.query);
  if (!wanted.length) throw bad('query holds only common words such as "the" or "og"; give a word to rank by');
  const limit = Object.hasOwn(args, 'limit') ? args.limit : LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw bad(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
  const index = createIndex();
  for (const d of args.docs) index.add(d.name, blocksOf(d.doc));
  const results = index.search(args.query, { limit }).map((r) => ({ name: r.file, heading: r.heading, anchor: r.anchor, path: r.path, score: r.score, snippet: r.snippet }));
  if (results.length) return result({ results }, false, 'search');
  const close = near(args.docs, wanted);
  return result(close.length ? { results, near: close } : { results }, false, 'search');
}
