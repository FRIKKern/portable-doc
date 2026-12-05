// SPDX-License-Identifier: Apache-2.0
// `portable-doc new --kind NAME`: a doc made from one of portable-doc.json's kinds (kinds.js), each section a
// heading at its level, in order, with an empty paragraph or a hint under it, so it passes check's structure
// order and presence rules from the start; a template's blocks fill the sections whose heading it has.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';

const text = (value) => [{ type: 'text', value }];
const fold = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The paragraph's words under section `s`: a bracketed hint with `hints`, "[optional]" for an optional section, else none. */
function hint(s, hints) {
  const parts = [];
  if (s.optional) parts.push('[optional]');
  if (hints) parts.push(`[Write the ${s.heading} section${s.minWords === undefined ? '' : `, at least ${s.minWords} word${s.minWords === 1 ? '' : 's'}`}]`);
  return parts.join(' ');
}

/** The blocks under each heading of `blocks`, up to the next heading as deep or shallower, by the heading's folded text (the first one wins). */
function sectionsOf(blocks) {
  const out = new Map();
  for (const [i, b] of blocks.entries()) {
    if (!isMap(b) || typeof b.type !== 'string' || !isHeading(b)) continue;
    const key = fold(toPlainText([b]));
    if (out.has(key)) continue;
    let end = i + 1;
    while (end < blocks.length && !(isMap(blocks[end]) && typeof blocks[end].type === 'string' && isHeading(blocks[end]) && levelOf(blocks[end]) <= levelOf(b))) end++;
    out.set(key, blocks.slice(i + 1, end));
  }
  return out;
}

/**
 * The doc kind `name` of `kinds` scaffolds: { title, meta: { kind }, blocks }. `requiredOnly` leaves optional
 * sections out; `template`, a doc, lends its meta and fills each section whose heading or an alias it has with
 * the blocks under that heading there.
 */
export function fromKind(kinds, name, { title = name, hints = false, requiredOnly = false, template } = {}) {
  const fill = sectionsOf(Array.isArray(template?.blocks) ? template.blocks : []);
  const blocks = [];
  for (const s of kinds[name].sections) {
    if (requiredOnly && s.optional) continue;
    blocks.push({ type: 'heading', level: s.level ?? 2, content: text(s.heading) });
    const key = [s.heading, ...(s.aliases ?? [])].map(fold).find((k) => fill.has(k));
    if (key === undefined) blocks.push({ type: 'paragraph', content: text(hint(s, hints)) });
    else {
      for (const b of fill.get(key)) blocks.push(b);
      fill.delete(key);
    }
  }
  return { title, meta: { ...(isMap(template?.meta) ? template.meta : {}), kind: name }, blocks };
}
