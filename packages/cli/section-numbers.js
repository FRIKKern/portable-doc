// SPDX-License-Identifier: Apache-2.0
// Section numbers (1, 1.1, 1.2, 2) for a doc's headings: outline --numbered prints them, render --numbered writes them.

/**
 * Each heading's section number, counted from level `top` (else the top level present): 1, 1.1, 1.2, 1.2.1, 2;
 * a skipped level counts 0. A heading above `top` gets null and leaves the count as it is.
 */
export function numbers(headings, top = headings.reduce((min, h) => Math.min(min, h.level), Infinity)) {
  const counts = [];
  return headings.map((h) => {
    if (h.level < top) return null;
    const at = h.level - top;
    while (counts.length < at) counts.push(0);
    counts.length = at + 1;
    counts[at] = (counts[at] ?? 0) + 1;
    return counts.join('.');
  });
}
