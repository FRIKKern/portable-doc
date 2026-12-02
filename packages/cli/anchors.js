// SPDX-License-Identifier: Apache-2.0
// Heading anchors as the React renderer writes them with headingIds (packages/react/src/blocks/core.ts).

/** Letters and digits of any script, lowercased; every other run one dash, as rendered heading anchors read. */
export const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** Each heading's anchor, in order: its own non-blank id, else a slug of its text, else `section`; `-2`, `-3` for repeats. */
export function anchors(headings) {
  const seen = new Set();
  // The next suffix to try for each repeated base: a suffix below it was taken when it was passed, and
  // taken names stay taken, so starting there gives the same anchors as counting from 2, and H headings
  // with one text cost H steps, not H x H.
  const next = new Map();
  return headings.map((h) => {
    const base = (typeof h.id === 'string' ? h.id.trim() : '') || slug(h.text) || 'section';
    let id = base;
    if (seen.has(id)) {
      let n = next.get(base) ?? 2;
      for (id = `${base}-${n}`; seen.has(id); id = `${base}-${++n}`);
      next.set(base, n + 1);
    }
    seen.add(id);
    return id;
  });
}
