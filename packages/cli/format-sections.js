// SPDX-License-Identifier: Apache-2.0
// format --sort-sections <n> (and a doc's meta.sortSections): within each parent section, the top-level
// sections at heading level n put in order by their heading's words, in the doc's meta.lang, each moving
// with every block and subsection under it. Blocks are moved, never changed, so ids and anchors stay.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const OPTIONS = { numeric: true, sensitivity: 'accent' };

/** The level a doc asks for in meta.sortSections, or undefined; throws an Error with plain words when it is not 1 to 6. */
export function metaSortLevel(doc) {
  const meta = isMap(doc) ? doc.meta : undefined;
  if (!isMap(meta) || !Object.hasOwn(meta, 'sortSections')) return undefined;
  const n = meta.sortSections;
  if (Number.isInteger(n) && n >= 1 && n <= 6) return n;
  throw new Error(`meta.sortSections must be a whole number from 1 to 6, not ${shown(JSON.stringify(n) ?? 'nothing').slice(0, 40)}`);
}

// Headings compared in the doc's language (en when it has none Intl takes), numbers by value, case ignored.
function collator(doc) {
  const lang = isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' ? doc.meta.lang : 'en';
  try {
    return new Intl.Collator(lang, OPTIONS);
  } catch {
    return new Intl.Collator('en', OPTIONS);
  }
}

// A heading's words on one line, as the plain-text writer gives them.
function words(block) {
  try {
    return toPlainText([block]).replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

const levelAt = (b) => (isMap(b) && typeof b.type === 'string' && isHeading(b) ? levelOf(b) : 0);

/**
 * Sorts `doc`'s top-level sections at heading `level` in place, within each parent section (a heading
 * above `level` stays where it is, and so do the blocks before a parent's first section). Returns each
 * section heading that moved, { from, to, text }, its old and new path, in its new order.
 */
export function sortSections(doc, level) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : null;
  if (!blocks) return [];
  const { compare } = collator(doc);
  const old = blocks.slice();
  const ends = (i) => i >= old.length || (levelAt(old[i]) > 0 && levelAt(old[i]) <= level);
  const order = [];
  let i = 0;
  while (i < old.length) {
    const at = levelAt(old[i]);
    if (at > 0 && at < level) {
      order.push(i++);
      continue;
    }
    while (!ends(i)) order.push(i++);
    const sections = [];
    while (i < old.length && levelAt(old[i]) === level) {
      const start = i++;
      while (!ends(i)) i++;
      sections.push({ start, end: i, text: words(old[start]) });
    }
    sections.sort((a, b) => compare(a.text, b.text));
    for (const s of sections) for (let k = s.start; k < s.end; k++) order.push(k);
  }
  const prefix = Array.isArray(doc) ? '' : '/blocks';
  const moved = [];
  order.forEach((from, to) => {
    blocks[to] = old[from];
    if (from !== to && levelAt(old[from]) === level) moved.push({ from: `${prefix}/${from}`, to: `${prefix}/${to}`, text: words(old[from]) });
  });
  return moved;
}

/** The lines format prints under a doc's name: one `  <from> -> <to>: <heading>` a moved section. */
export const sectionLines = (moves) => moves.map((m) => `  ${m.from} -> ${m.to}: ${shown(m.text)}\n`).join('');
