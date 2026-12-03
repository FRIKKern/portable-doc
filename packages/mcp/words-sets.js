// SPDX-License-Identifier: Apache-2.0
// The words tool on a list of { name, doc }: the docs as portable-doc words <folder> reads a folder holding
// them under those names, sorted by name, for the CLI's wordList. tools/words.js takes the arguments.

import { isName } from './graph.js';
import { clip } from './section.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_WORDS_DOCS = 200;

const quoted = (s) => JSON.stringify(clip(s));

/** [{ file, blocks }] for wordList, sorted by name as a folder's files are; InvalidParams for a bad entry, a name given twice or too many docs. */
export function wordSets(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_WORDS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_WORDS_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name must be a relative .json path such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  return docs
    .map(({ name, doc }) => ({ file: name, blocks: Array.isArray(doc) ? doc : doc.blocks }))
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}
