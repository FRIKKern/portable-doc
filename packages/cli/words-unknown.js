// SPDX-License-Identifier: Apache-2.0
// `portable-doc words --unknown`: the words across docs that lint's spelling rule names, with counts, first
// places and a likely-typo flag, and --write adding the kept ones to a dictionary file.

import fs from 'node:fs';
import path from 'node:path';
import { dictionaryOf, outside } from './config.js';
import { dictionaryWords, editsApart, spellingSet, suggestions, unknownWords } from './lint-spelling.js';
import { UsageError, readUtf8, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The Set the spelling rule holds words against under `config`: lint.dictionaries and lint.words; none, an empty Set. */
export function spellingDictionary(config) {
  if (config?.lint?.dictionaries) return dictionaryOf(config).dictionary;
  return spellingSet([], config?.lint?.words ?? []);
}

/**
 * The words of `docs` ([{ file, blocks }]) in no word of `dictionary`, as the spelling rule finds them:
 * [{ word, count, first: { file, path }, typo }], most frequent first, then A to Z. typo: a dictionary
 * word is one edit away and the word is seen once or twice.
 */
export function unknownList(docs, dictionary) {
  const all = new Map();
  for (const { file, blocks } of docs) {
    for (const [key, { word, path: at, count }] of unknownWords(blocks, dictionary)) {
      const row = all.get(key);
      if (row) row.count += count;
      else all.set(key, { key, word, count, first: { file, path: at } });
    }
  }
  const rows = [...all.values()].map(({ key, word, count, first }) => ({ word, count, first, typo: count <= 2 && suggestions(key, dictionary).some((s) => editsApart(key, s) <= 1), key }));
  rows.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return rows.map(({ key, ...row }) => row);
}

/**
 * Appends to dictionary file `file` (inside folder `root`) each word of `words` it does not hold yet,
 * one per line, sorted. Returns how many it added.
 */
export function addToDictionary(file, words, root) {
  const at = path.resolve(file);
  let parent;
  try {
    parent = fs.realpathSync(path.dirname(at));
  } catch (error) {
    throw new UsageError(`--write ${shown(file)}: ${readWords(error)}`);
  }
  if (outside(path.relative(fs.realpathSync(root), path.join(parent, path.basename(at))))) throw new UsageError(`--write ${shown(file)} is not inside ${shown(root)}; give a dictionary file in the project`);
  let text = '';
  if (fs.existsSync(at)) {
    try {
      text = readUtf8(at);
    } catch (error) {
      throw new UsageError(`--write ${shown(file)}: ${readWords(error)}`);
    }
  }
  const had = new Set(dictionaryWords(text));
  const add = new Map();
  for (const w of words) {
    const key = dictionaryWords(w)[0];
    if (key !== undefined && !had.has(key) && !add.has(key)) add.set(key, w);
  }
  if (!add.size) return 0;
  const lines = [...add].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, w]) => `${w}\n`);
  try {
    fs.appendFileSync(at, `${text === '' || text.endsWith('\n') ? '' : '\n'}${lines.join('')}`);
  } catch (error) {
    throw new UsageError(`--write ${shown(file)}: ${writeWords(error)}`);
  }
  return add.size;
}
