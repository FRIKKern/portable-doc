// SPDX-License-Identifier: Apache-2.0
// Heading anchors as the React renderer writes them with headingIds (packages/react/src/blocks/core.ts).

/** Letters and digits of any script, lowercased; every other run one dash, as rendered heading anchors read. */
export const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** Each heading's anchor, in order: its own non-blank id (a string, or a number as written), else a slug of its text, else `section`; repeats get -2, -3. */
export function headingAnchors(headings) {
  const seen = new Set();
  return headings.map(({ text, id }) => {
    const own = typeof id === 'string' ? id.trim() : typeof id === 'number' && Number.isFinite(id) ? String(id) : '';
    const base = own || slug(text) || 'section';
    let anchor = base;
    for (let n = 2; seen.has(anchor); n++) anchor = `${base}-${n}`;
    seen.add(anchor);
    return anchor;
  });
}
