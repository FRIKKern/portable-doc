// SPDX-License-Identifier: Apache-2.0
// `portable-doc new --from`: an existing doc's outline as a fresh doc to fill in, each heading
// kept (level and text, no id) with one placeholder paragraph under it.

import { outline } from './commands/outline.js';

export const PLACEHOLDER = 'Write this section.';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (value) => (value === '' ? [] : [{ type: 'text', value }]);

/**
 * The skeleton of `doc`: { title, blocks } with each of its headings, nested ones too, in order,
 * at the top level, each followed by a placeholder paragraph; null when it has no headings.
 * The title is `title` when given, else the source's own, else "Untitled". Meta is not copied.
 */
export function skeleton(doc, title) {
  const headings = outline(Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
  if (!headings.length) return null;
  const blocks = [];
  for (const h of headings) {
    blocks.push({ type: 'heading', level: h.level, content: text(h.text) });
    blocks.push({ type: 'paragraph', content: text(PLACEHOLDER) });
  }
  const own = isMap(doc) && typeof doc.title === 'string' ? doc.title : 'Untitled';
  return { title: title ?? own, blocks };
}
