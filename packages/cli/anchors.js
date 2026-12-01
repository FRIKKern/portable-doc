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
  return headings.map((h) => {
    const base = (typeof h.id === 'string' ? h.id.trim() : '') || slug(h.text) || 'section';
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
    seen.add(id);
    return id;
  });
}
