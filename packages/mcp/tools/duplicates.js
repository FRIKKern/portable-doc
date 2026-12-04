// SPDX-License-Identifier: Apache-2.0
// The duplicates MCP tool. tools.js lists this file as the tool duplicates, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { duplicateGroups, groupsJson } from '../../cli/commands/duplicates.js';
import { MAX_DOCS } from '../../cli/index-file.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 470;
export const help = 'group the paragraphs, list items and callouts copied across the docs sent, word for word or nearly';
export const flow = 'packages/cli/commands/duplicates.js duplicateGroups ─► { duplicates: [{ similarity, copies: [{ file, path }] }] }';
export const readme = `| \`duplicates\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`, \`name\` a relative path such as \`guide/setup.json\`), optional \`min_words\` (3 to 1000, default 20) and \`similarity\` (0.5 to 1, default 0.9) | \`{ duplicates: [{ similarity, copies: [{ file, path }] }] }\`, the list \`portable-doc duplicates --json\` prints for a folder holding those docs under those names: each group of paragraphs, list items and callouts of \`min_words\` words or more found in two or more docs, identical or with word 3-grams overlapping by \`similarity\` or more; a bad entry or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Group the paragraphs, list items and callouts copied across the docs sent, as portable-doc duplicates --json does for a folder holding them under their names, so copies that drift apart are found. ' +
    'Texts of min_words words or more (words folded as search folds them) with the same words make one group; a text whose word 3-grams overlap another\'s by similarity or more (shared over all) joins it. Only texts sharing one of their rarest 3-grams are compared. ' +
    'Gives { duplicates: [{ similarity, copies: [{ file, path }] }] }: groups found in two or more docs, in name order, each copy its doc name and block path; similarity 1 for identical copies. Nothing is read, written or fetched.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'The docs to look through: each its relative path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative path, such as guide/setup.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      min_words: { type: 'integer', minimum: 3, maximum: 1000, default: 20, description: 'Leave out texts shorter than this many words' },
      similarity: { type: 'number', minimum: 0.5, maximum: 1, default: 0.9, description: 'How close a near copy must be: shared word 3-grams over all of the two; 1 finds exact copies only' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(String(s).slice(0, 80));
// A name a folder could hold: a relative path such as guide/setup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be an array of 1 to ${MAX_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const minWords = args.min_words ?? 20;
  if (!Number.isSafeInteger(minWords) || minWords < 3 || minWords > 1000) throw bad(`min_words must be a whole number from 3 to 1000, not ${quoted(JSON.stringify(minWords))}`);
  const similarity = args.similarity ?? 0.9;
  if (typeof similarity !== 'number' || !(similarity >= 0.5 && similarity <= 1)) throw bad(`similarity must be a number from 0.5 to 1, not ${quoted(JSON.stringify(similarity))}`);
  // In name order, as the folder walk sorts the files it finds.
  const sorted = [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const groups = duplicateGroups(sorted.map((d) => ({ file: d.name, doc: d.doc })), { minWords, similarity });
  return result({ duplicates: groupsJson(groups) }, false, 'duplicates');
}
