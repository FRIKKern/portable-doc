// SPDX-License-Identifier: Apache-2.0
// The words a writer with forms of its own (email, chat) owes a block: each word of the block that
// the plain-text writer writes. Such a writer writes a block in its own form when that form shows
// them all, else as the block's plain text, so a block it has no form for, or a form that drops a
// word, still reads as its words. The word test (writers-keep-words.test.mjs) holds both to it.

import { toPlainText } from './index.js';
import { isMap } from './util.js';

export const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];

/** Each word of each string in `x`, but those under `type`, `_type` or a key in `skip`. */
function ownWords(x, skip, out, key = '') {
  if (typeof x === 'string') {
    if (key !== 'type' && key !== '_type' && !skip.has(key)) for (const w of wordsIn(x)) out.add(w);
  } else if (Array.isArray(x)) for (const y of x) ownWords(y, skip, out, key);
  else if (isMap(x)) for (const k of Object.keys(x)) ownWords(x[k], skip, out, k);
  return out;
}

/**
 * Block `b`'s plain text when `shown`, the set of words a writer's own form of it shows, lacks a
 * word of `b` that its plain text writes; else null. Words under a key in `skip` (an address the
 * form keeps in an attribute or leaves out on purpose) are not owed.
 */
export function plainWhenDropped(b, shown, skip = new Set()) {
  const text = toPlainText([b]);
  const plain = new Set(wordsIn(text));
  for (const w of ownWords(b, skip, new Set())) if (plain.has(w) && !shown.has(w)) return text;
  return null;
}
