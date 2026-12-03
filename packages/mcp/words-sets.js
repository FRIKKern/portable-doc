// SPDX-License-Identifier: Apache-2.0
// The words tool on a list of { name, doc }: one word list across the set, by the code portable-doc
// words <folder> --json runs (../cli/commands/words.js wordList). tools/words.js takes the arguments.

import { wordList } from '../cli/commands/words.js';
import { MAX_OUTLINE_DOCS, named } from './outline-sets.js';

export const MAX_WORDS_DOCS = MAX_OUTLINE_DOCS;

/**
 * [{ word, count, places }] for a list of { name, doc }, read in name order as a folder is, what portable-doc
 * words --json prints for those docs written as files under those names (name for each place's file); blocks
 * of a type in `skip`, and every block inside them, are left out.
 */
export function wordSets(docs, size, skip) {
  return wordList(named(docs, size).map(({ name, doc }) => ({ file: name, blocks: Array.isArray(doc) ? doc : doc.blocks })), skip);
}

/** A row of the set's list as the tool gives it: { word, count, first: { name, path } }. */
export const firstOf = (r) => ({ word: r.word, count: r.count, first: { name: r.places[0].file, path: r.places[0].path } });
