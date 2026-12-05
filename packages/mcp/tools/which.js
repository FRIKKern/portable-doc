// SPDX-License-Identifier: Apache-2.0
// The which MCP tool. tools.js lists this file as the tool which, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { byRank, whichRow } from '../../cli/commands/which.js';
import { MAX_DOCS } from '../../cli/index-file.js';
import { queryWords } from '../../cli/search-index.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 223;
export const help = 'name the doc and section that best match a few words of a title, alias or heading';
export const flow = 'packages/cli/commands/which.js whichRow ─► { matches: [{ name, anchor, title, score }] }';
export const readme = `| \`which\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`, \`name\` a relative path such as \`api/limits.json\`), \`words\`, optional \`limit\` (1 to 50, default 5) | \`{ matches: [{ name, anchor, title, score }] }\`, best first, the ranking \`portable-doc which --json\` prints for the same docs written as files named \`name\`: a title match weighs 3, a \`meta.aliases\` match 2 and a heading 1, times the share of the words it holds, at least half of them; \`anchor\` the best heading's \`#anchor\`, \`null\` for a title or alias; no match gives \`matches: []\`; blank words or only common words, a bad entry or a name used twice is \`InvalidParams\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Find the doc, and the section in it, that a few words of its title, an alias or a heading name, as portable-doc which --json ranks a folder holding the docs under their names, so an agent opens the right doc before editing. ' +
    'Words fold as search folds them (case, accents, common words such as "the" left out) and match a word that is the same, that they start or that is one letter off. A title match weighs 3, a meta.aliases match 2 and a heading 1, times the share of the words it holds; at least half must match. No body text is matched. ' +
    'Gives { matches: [{ name, anchor, title, score }] }, best first, at most limit (default 5); anchor is the heading\'s #anchor, null for a title or alias match. Nothing is read, written or fetched.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'The docs to look in: each its relative path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative path, such as api/limits.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      words: { type: 'string', description: 'A few words of the title, alias or heading, such as rate limits' },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 5, description: 'How many matches to give at most' },
    },
    required: ['docs', 'words'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(String(s).slice(0, 80));
// A name a folder could hold: a relative path such as api/limits.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

export function handler(args, size) {
  const { docs, words } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be an array of 1 to ${MAX_DOCS} { name, doc } entries`);
  if (typeof words !== 'string' || words.trim() === '') throw bad('words must be the words of a title, alias or heading to look for');
  const wanted = queryWords(words);
  if (!wanted.length) throw bad(`words ${quoted(words)} holds only common words such as "the" or "og"; give a word to match`);
  const limit = args.limit ?? 5;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw bad(`limit must be a whole number from 1 to 50, not ${String(JSON.stringify(limit)).slice(0, 80)}`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as api/limits.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const rows = docs.map((d) => whichRow(d.doc, wanted, d.name)).filter(Boolean).sort(byRank);
  return result({ matches: rows.slice(0, limit).map(({ path: name, ...row }) => ({ name, ...row })) }, false, 'which');
}
