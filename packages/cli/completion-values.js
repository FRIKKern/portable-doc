// SPDX-License-Identifier: Apache-2.0
// The values the completion scripts offer, written into the script when it is printed:
// block types and aliases (as `types` lists them) and reason codes (as `codes` lists them).

import { CODES, blockSchema } from '@portable-doc/validate';

// Only plain words go into a script, so no name can break its quoting.
const plain = (words) => words.filter((w) => /^[A-Za-z0-9_-]+$/.test(w));

/** The block type names and aliases, sorted. */
export function typeWords() {
  const blocks = Object.keys(blockSchema.definitions?.blocks ?? {});
  const aliases = Object.keys(blockSchema.definitions?.aliases ?? {});
  return plain([...new Set([...blocks, ...aliases])]).sort();
}

/** The reason codes, in the order `codes` lists them. */
export const codeWords = () => plain([...CODES]);

/** { types, codes }: the type words, the code words, and which command takes which as its one argument. */
export function completionValues() {
  const types = typeWords();
  const codes = codeWords();
  return { types, codes, args: { types, codes } };
}
