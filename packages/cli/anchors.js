// SPDX-License-Identifier: Apache-2.0
// Heading anchors as the React renderer writes them with headingIds
// (headingIdAttr in packages/react/src/blocks/core.ts), for commands that link to them.

/** A heading text's slug: letters and digits of any script, lowercased; every other run is one `-`, none at the ends. */
export const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** An anchor maker for one render: anchor(ownId, text) is the heading's own non-blank id, else its text's slug, else `section`, made unique with `-2`, `-3`. */
export function anchors() {
  const seen = new Set();
  return (own, text) => {
    const base = (typeof own === 'string' ? own : typeof own === 'number' ? String(own) : '').trim() || slug(text) || 'section';
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
    seen.add(id);
    return id;
  };
}
