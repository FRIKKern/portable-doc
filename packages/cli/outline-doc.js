// SPDX-License-Identifier: Apache-2.0
// `portable-doc new --outline`: a doc skeleton from a plain-text outline, as a writer plans one in a note
// or a ticket. Each line is a heading at its indent (two spaces or one tab a level), a "- " or "* " line
// an item of the list under the heading above it, and every heading with no items gets a place to write.

import { slug } from './anchors.js';

export const MAX_OUTLINE_LINES = 5000;
export const MAX_OUTLINE_BYTES = 1024 * 1024;

const text = (value) => (value === '' ? [] : [{ type: 'text', value }]);
const ITEM = /^[-*] /;

/** Levels a line is indented by: one per tab, one per two spaces. */
function indentOf(line) {
  let tabs = 0;
  let spaces = 0;
  for (const ch of line) {
    if (ch === '\t') tabs++;
    else if (ch === ' ') spaces++;
    else break;
  }
  return tabs + Math.floor(spaces / 2);
}

/**
 * The doc an outline describes: { doc, notes } or { error }. `title` wins over the first line, which is
 * otherwise the title and no heading; `level` is the first level's heading level; `hints` writes
 * "[Write about <heading>]" where an empty paragraph would go; `ids` gives each heading a slug id.
 * `notes` are heading-jump lines, each naming its line, as lint words the rule.
 */
export function fromOutline(source, { title, level = 2, hints = false, ids = false } = {}) {
  if (Buffer.byteLength(source) > MAX_OUTLINE_BYTES) return { error: 'is over 1 MB, the most an outline may be' };
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  if (lines.length > MAX_OUTLINE_LINES) return { error: `has ${lines.length} lines; an outline may have at most 5,000` };
  let docTitle = title;
  // Items before any heading (only when --title is given), then each heading with its items.
  const lead = [];
  const sections = [];
  const notes = [];
  let previous = null;
  for (let i = 0; i < lines.length; i++) {
    const words = lines[i].trim();
    if (words === '') continue;
    const item = ITEM.test(words);
    if (docTitle === undefined) {
      if (item) return { error: `line ${i + 1}: the first line is the doc's title, not a list item; give --title` };
      docTitle = words;
      continue;
    }
    if (item) {
      (sections.at(-1)?.items ?? lead).push(words.slice(2).trim());
      continue;
    }
    const at = level + indentOf(lines[i]);
    if (at > 6) return { error: `line ${i + 1}: indented to h${at}; headings go to h6` };
    if (previous !== null && at > previous + 1) notes.push(`line ${i + 1}: h${previous} is followed by h${at}; make it h${previous + 1} (heading-jump)`);
    previous = at;
    sections.push({ level: at, words, items: [] });
  }
  if (docTitle === undefined) return { error: 'is empty; give one line per heading' };
  const list = (items) => ({ type: 'list', ordered: false, items: items.map(text) });
  const blocks = lead.length ? [list(lead)] : [];
  const taken = new Set();
  for (const s of sections) {
    const heading = { type: 'heading', level: s.level, content: text(s.words) };
    if (ids) {
      const base = slug(s.words) || 'section';
      let id = base;
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
      taken.add(id);
      heading.id = id;
    }
    blocks.push(heading, s.items.length ? list(s.items) : { type: 'paragraph', content: text(hints ? `[Write about ${s.words}]` : '') });
  }
  return { doc: { title: docTitle, blocks }, notes };
}
