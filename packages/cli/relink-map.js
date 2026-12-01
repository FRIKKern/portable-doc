// SPDX-License-Identifier: Apache-2.0
// `relink --map <file>`: the old and new address pairs, one per line, that one relink run applies.

import { UsageError, readUtf8, readWords } from './shared.js';
import { shown } from './words.js';

/**
 * The pairs in `file` as [{ line, from, to }]: one pair per line, old and new separated by spaces
 * or a tab; blank lines and lines starting with # are skipped. A line with one word or three, or a
 * file that cannot be read or has no pair, is a usage error. `check(from, to)` returns words for
 * a pair that cannot be used, or nothing.
 */
export function readPairs(file, check = () => undefined) {
  let text;
  try {
    text = readUtf8(file).replace(/^﻿/, '');
  } catch (error) {
    throw new UsageError(`--map ${shown(file)}: ${readWords(error)}`);
  }
  const pairs = [];
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const words = line.split(/[ \t]+/);
    const at = `${shown(file)}:${i + 1}`;
    if (words.length !== 2) throw new UsageError(`${at}: give an old address and a new one, separated by spaces or a tab, not ${words.length === 1 ? 'one word' : `${words.length} words`}`);
    const wrong = check(words[0], words[1]);
    if (wrong) throw new UsageError(`${at}: ${wrong}`);
    pairs.push({ line: i + 1, from: words[0], to: words[1] });
  }
  if (!pairs.length) throw new UsageError(`--map ${shown(file)} has no pair of addresses`);
  return pairs;
}
