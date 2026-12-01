// SPDX-License-Identifier: Apache-2.0
// Heading anchors as the React renderer writes them with headingIds (packages/react/src/blocks/core.ts, headingIdAttr).

/** A slug of `text`: letters and digits of any script, lowercased; every other run is one `-`, none at the ends. */
export const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** An anchor maker for one doc: anchor(id, text) gives the heading's own non-blank id, else the slug of its text, else 'section', made unique with -2, -3 in call order. */
export function anchors() {
  const seen = new Set();
  return (id, text) => {
    const base = (typeof id === 'string' ? id.trim() : '') || slug(text) || 'section';
    let out = base;
    for (let n = 2; seen.has(out); n++) out = `${base}-${n}`;
    seen.add(out);
    return out;
  };
}
