// SPDX-License-Identifier: Apache-2.0
// The closest allowed name to a mistyped one, alone: nothing Node-only, so the playground's config reader bundles it.

/** Edit distance between two strings (insert, delete or change one character, counted by code point). */
export function distance(a, b) {
  [a, b] = [Array.from(a), Array.from(b)];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/**
 * The name in `names` closest to `word`, within 2 edits, or undefined when none is that close.
 * Case is ignored (NOT_A_DOC finds not_a_doc); the first best name wins a tie and comes back as written.
 */
export function closest(word, names) {
  let best;
  let bestDistance = 3;
  for (const name of names) {
    const d = distance(word.toLowerCase(), name.toLowerCase());
    if (d < bestDistance) [best, bestDistance] = [name, d];
  }
  return best;
}
