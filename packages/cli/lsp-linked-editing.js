// SPDX-License-Identifier: Apache-2.0
// Linked editing ranges in `portable-doc lsp`: with the cursor in a block's "id" value, or in the anchor part of
// a #link to that block in the same doc, the id's characters and the anchor part of each #link naming it, so
// typing in one types in all (as an HTML tag pair does). Links in other docs are rename's work (lsp-navigate.js),
// and so is a heading with no id that links reach by its slug: neither gets ranges. Only places written plainly
// count: an id or href spelled with JSON escapes, or a wikilink, would not stay equal character by character.

import { VALID, model, resolve, siteAt } from './lsp-navigate.js';
import { offsetAt } from './lsp-text.js';

// The characters an id may hold, as rename checks a new id: the editor stops a linked edit at any other.
export const WORD_PATTERN = VALID.source.replace(/^\^|\$$/g, '');

// The editor asks on each cursor move, mostly in a doc that has not changed: the last model is kept.
let last = { text: null, m: null };
const modelOf = (text) => {
  if (last.text !== text) last = { text, m: model(text) };
  return last.m;
};

/** A place's JSON string read plainly: its body is `value` with no escapes. */
const plain = (m, s, value) => m.body.slice(s.start - m.shift, s.end - m.shift) === JSON.stringify(value);

/** The LinkedEditingRanges at `position` in a doc's text: { ranges, wordPattern }, or null when nothing is linked there. */
export function linkedEditingRanges(text, position) {
  const m = modelOf(text);
  const site = m && siteAt(m, text, position);
  if (!site || site.path === undefined) return null;
  const block = m.ids.find((i) => i.path === site.path);
  if (!block || !VALID.test(block.id) || !plain(m, block, block.id)) return null;
  const href = `#${block.id}`;
  const links = m.links.filter((l) => l.file === null && !l.wiki && l.href === href && plain(m, l, href) && resolve(m, l.anchor, false) === site.path);
  // The cursor must sit in the part that changes: the id's characters, or a link's after its #.
  const offset = offsetAt(text, m.starts, position);
  const within = (s, from) => offset >= s.start + from && offset <= s.end - 1;
  if (site.id ? !within(block, 1) : !links.includes(site.link) || !within(site.link, 2)) return null;
  const ranges = [m.range(block.start + 1, block.end - 1), ...links.map((l) => m.range(l.start + 2, l.end - 1))];
  return { ranges, wordPattern: WORD_PATTERN };
}
