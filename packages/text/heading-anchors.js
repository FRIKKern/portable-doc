// SPDX-License-Identifier: Apache-2.0
// Heading anchors for toMarkdown's headingIds, by the React renderer's rule (packages/cli/anchors.js).

/** Letters and digits of any script, lowercased; every other run one dash. */
export const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** A heading's anchor: its own non-blank id, else a slug of its text, else `section`; `-2`, `-3` once `seen` holds it. */
export function anchor(seen, id, text, next = null) {
  const base = (typeof id === 'string' ? id.trim() : '') || slug(text) || 'section';
  let out = base;
  if (seen.has(out)) {
    let n = next ? (next.get(base) ?? 2) : 2;
    while (seen.has(`${base}-${n}`)) n++;
    out = `${base}-${n}`;
    if (next) next.set(base, n + 1);
  }
  seen.add(out);
  return out;
}
