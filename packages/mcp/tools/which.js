// SPDX-License-Identifier: Apache-2.0
// The which MCP tool: the docs, and the section in each, that a few words of a title, an alias or a heading
// name, from the ranking portable-doc which uses. tools.js lists this file as the tool which, at its order;
// the bin's --help and the README's tool table are built from help, flow and readme. See tools.js.

import { ranked, wantedWords, whichRow } from '../../cli/commands/which.js';
import { MAX_DOCS } from '../../cli/index-file.js';
import { UsageError } from '../../cli/usage-error.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

// Each query word is weighed against every word of every title, alias and heading: a short query keeps that quick.
export const MAX_WORDS_LENGTH = 200;

export const order = 455;
export const help = 'name the docs and sections that best match some words of a title, an alias or a heading, as portable-doc which does';
export const flow = 'packages/cli/commands/which.js whichRow + ranked ─► { matches: [{ name, anchor, title, score }] }';
export const readme =
  `| \`which\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`api/limits.json\`), \`words\` (1 to ${MAX_WORDS_LENGTH} characters), optional \`limit\` (1 to 50, default 5) | ` +
  '`{ matches: [{ name, anchor, title, score }] }`, best first, the ranking `portable-doc which --all --json` prints for the same docs: a title match weighs 3, an alias 2 and a heading 1, times the share of the words it holds, at least half of them; `anchor` is the heading\'s `#name` for a heading match, else `null`; no match gives `[]`; ' +
  'nothing is read, written or fetched; a bad entry, a name used twice or words that are only common words is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Find the doc, and the section in it, that a few words name, as portable-doc which --json does for a folder holding the docs sent under their names, so an agent asked to "update the rate limits page" opens the right doc before editing. ' +
    'Each doc is ranked by how well the words match its title (weight 3), its meta.aliases (2) and its headings (1), folded as search folds them (case and accents, common words such as "the" left out); a word matches a word that is the same, that it starts or that is one letter off, and at least half the words must match. No body text is matched. ' +
    'Gives { matches: [{ name, anchor, title, score }] }, best first (ties by name), at most limit (default 5): anchor the #name of the best heading for a heading match, else null; score rounded to two places. No match gives an empty list. Nothing is read, written or fetched.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'The docs to look through: each its relative path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', minLength: 1, description: 'The relative path, such as api/limits.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      words: { type: 'string', minLength: 1, maxLength: MAX_WORDS_LENGTH, description: 'Some words of the title, an alias or a heading, such as rate limits' },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 5, description: 'How many matches to give at most' },
    },
    required: ['docs', 'words'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { docs, words } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be an array of 1 to ${MAX_DOCS} { name, doc } entries`);
  if (typeof words !== 'string' || words.trim() === '' || words.length > MAX_WORDS_LENGTH) throw bad(`words must be a string of 1 to ${MAX_WORDS_LENGTH} characters, the words of a title, alias or heading`);
  const limit = args.limit ?? 5;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw bad(`limit must be a whole number from 1 to 50, not ${String(JSON.stringify(limit)).slice(0, 80)}`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${shown(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? shown(entry.name) : 'must be a string and'} is not a relative .json path such as api/limits.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${shown(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  let wanted;
  try {
    wanted = wantedWords(words);
  } catch (error) {
    if (error instanceof UsageError) throw bad(error.message);
    throw error;
  }
  const rows = ranked(docs.map(({ name, doc }) => whichRow({ path: name, doc }, wanted)).filter(Boolean));
  return result({ matches: rows.slice(0, limit).map(({ path, ...rest }) => ({ name: path, ...rest })) }, false, 'which');
}
