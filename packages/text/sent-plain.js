// SPDX-License-Identifier: Apache-2.0
// The plain-text writer under the email and chat writers. A block they have no form for, and a
// top-level block whose form would drop words plain text keeps, is written as its plain text, so a
// doc sent by email or posted to a chat loses no words: a steps, tabs, columns or footnote block too.

import { toPlainText } from './index.js';

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];

/** A block's plain text, as toPlainText writes it alone: '' for none. */
export const plainText = (b) => toPlainText([b]).trimEnd();

/**
 * A block's plain text with its addresses left out, which a form writes in an attribute or not at
 * all: links as notes, cut off the end ([1] address, [2] address, …), images as their alt.
 */
function plainWords(b) {
  const lines = toPlainText([b], { links: 'notes', images: 'alt' }).trimEnd().split('\n');
  let at = lines.length - 1;
  let want = null;
  for (let m; at >= 0 && (m = /^\[(\d+)\] \S/.exec(lines[at])) && (want === null || Number(m[1]) === want); at--) want = Number(m[1]) - 1;
  return (want === 0 ? lines.slice(0, at + 1) : lines).join('\n');
}

/** Whether `written`, a block's form as text, holds every word plain text writes of the block. */
export function keepsWords(b, written) {
  const have = new Set(wordsIn(written));
  return wordsIn(plainWords(b)).every((w) => have.has(w));
}
