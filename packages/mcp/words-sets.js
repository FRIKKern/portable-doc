// SPDX-License-Identifier: Apache-2.0
// The words tool on a list of { name, doc }: one word list across the set with each word's count and first
// doc and block, by the word list portable-doc words <folder> builds (../cli/commands/words.js). tools/words.js
// takes the arguments.

import path from 'node:path';
import { wordList } from '../cli/commands/words.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_WORDS_DOCS = 200;

const quoted = (s) => JSON.stringify(s.slice(0, 80));
// A name a folder could hold: a relative path such as guide/setup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

/** The list checked and sorted by name, as words <folder> sorts its files; InvalidParams for a bad entry, a name given twice or too many docs. */
function named(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_WORDS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_WORDS_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  return [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * The rows of words across a list of { name, doc }, docs sorted by name: [{ word, count, first: { name, path } }],
 * most frequent first, then by word, kept when `keep(row)` holds; what portable-doc words <folder> --json lists
 * for a folder holding those docs under those names, first its first place with name for file.
 */
export function wordsSets(docs, size, skip, keep) {
  const sorted = named(docs, size).map(({ name, doc }) => ({ file: name, blocks: Array.isArray(doc) ? doc : doc.blocks }));
  return wordList(sorted, skip)
    .filter(keep)
    .map((r) => ({ word: r.word, count: r.count, first: { name: r.places[0].file, path: r.places[0].path } }));
}
