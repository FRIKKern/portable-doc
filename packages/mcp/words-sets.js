// SPDX-License-Identifier: Apache-2.0
// The words tool on a list of { name, doc }: one word list across the set, each word with its count and its
// first doc and block, by the word list portable-doc words <folder> builds. tools/words.js takes the arguments.

import { fold, wordList } from '../cli/commands/words.js';
import { named } from './outline-sets.js';

export const MAX_WORDS_DOCS = 200;

/**
 * The rows portable-doc words --json prints for a folder holding `docs` under their names, sorted by name as
 * a folder's files are: [{ word, count, places: [{ file, path }] }], file the doc's name. Blocks of `skip`
 * types are left out, words `known` holds (folded) and words seen fewer than `min` times are not listed.
 * InvalidParams for a bad entry, a name given twice or more than MAX_WORDS_DOCS docs.
 */
export function wordSetRows(docs, size, skip, known, min) {
  const list = named(docs, size).map(({ name, doc }) => ({ file: name, blocks: Array.isArray(doc) ? doc : doc.blocks }));
  return wordList(list, skip).filter((r) => r.count >= min && !known.has(fold(r.word)));
}
