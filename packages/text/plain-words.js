// SPDX-License-Identifier: Apache-2.0
// The words a writer with forms for only some blocks owes the rest. toEmailHtml and toChatMessages
// write a block with no form of their own as its plain text (toPlainText), and a block whose form
// would leave out a word of its own that its plain text writes as its plain text too, so neither
// loses a word the plain-text writer keeps (writers-keep-words.test.mjs holds all three to it).

import { toPlainText } from './index.js';

const WORD = /\p{L}[\p{L}\p{N}]*/gu;
/** The words of a string, as the word test counts them. */
export const wordsIn = (s) => s.match(WORD) ?? [];

/** A block's plain text, without the space after it ('' when it writes none). */
export const plainOf = (b) => toPlainText([b]).replace(/\s+$/, '');

/**
 * The words of a block's own strings that `plain`, its plain text, writes: a node's `type` aside,
 * and the fields named in `skip` (an address the writer keeps in an attribute).
 */
export function owedWords(b, plain, skip = []) {
  const said = new Set(wordsIn(plain));
  const owed = new Set();
  const stack = [[b, '']];
  while (stack.length) {
    const [x, key] = stack.pop();
    if (typeof x === 'string') {
      if (key !== 'type' && key !== '_type' && !skip.includes(key)) for (const w of wordsIn(x)) if (said.has(w)) owed.add(w);
    } else if (Array.isArray(x)) for (const y of x) stack.push([y, key]);
    else if (x && typeof x === 'object') for (const k of Object.keys(x)) stack.push([x[k], k]);
  }
  return owed;
}

/** Whether `written`, a set of words, holds each of `owed`. */
export const keepsAll = (owed, written) => [...owed].every((w) => written.has(w));
