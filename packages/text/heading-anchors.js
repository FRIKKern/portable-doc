// SPDX-License-Identifier: Apache-2.0
// Heading anchors for toMarkdown's headingIds, by the React renderer's rule (packages/cli/anchors.js).

/** Letters and digits of any script, lowercased; every other run one dash. */
export const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** A heading's anchor: its own non-blank id, else a slug of its text, else `section`; `-2`, `-3` once `seen` holds it. */
export function anchor(seen, id, text) {
  const base = (typeof id === 'string' ? id.trim() : '') || slug(text) || 'section';
  let out = base;
  for (let n = 2; seen.has(out); n++) out = `${base}-${n}`;
  seen.add(out);
  return out;
}
