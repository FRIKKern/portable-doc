// SPDX-License-Identifier: Apache-2.0
// Document highlights in `portable-doc lsp`: with the cursor on a target or on a reference to it, every place in
// the same doc that names it. On a #link, a block's id or a heading (its text or anywhere in it): the block's id
// and heading text (kind Text) and every #link and [[#wikilink]] to it (kind Read), resolved as definition and
// references resolve them (lsp-navigate.js, anchors.js). On a [n] marker or note n: the note (Text) and each of
// its markers (Read), found as lsp-footnotes.js finds them. On a [@key] citation: every citation of that key. On
// a #tag node's name or a meta.tags entry: every use of the tag, or of the part under the cursor (ops in
// ops/oncall), nested tags too. Anywhere else, nothing.

import { pointerOffsets } from './check-sarif.js';
import { citedKeys, citations } from './citations.js';
import { outline } from './doc-anchors.js';
import { footnoteSites, unitOffsets } from './lsp-footnotes.js';
import { model, resolve, siteAt } from './lsp-navigate.js';
import { tagAt } from './lsp-rename-tag.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { tagsOf } from './tags-core.js';

export const TEXT = 1;
export const READ = 2;

/** On a marker or a note: note n (Text) and each [n] marker (Read); null off both, or with no footnote block. */
function footnoteHighlights(text, position, f) {
  if (!f) return null;
  const offset = offsetAt(text, f.starts, position);
  const inside = (s) => offset >= s.start && offset <= s.end;
  const marker = f.markers.find(inside);
  const n = marker ? marker.n : f.notes.findIndex(inside) + 1;
  if (n === 0) return null;
  const mark = (s, kind) => ({ range: { start: positionAt(f.starts, s.start), end: positionAt(f.starts, s.end) }, kind });
  const note = f.notes[n - 1];
  return [...(note ? [mark(note, TEXT)] : []), ...f.markers.filter((x) => x.n === n).map((x) => mark(x, READ))];
}

// Per model, read once: the doc's citation sites and its headings.
const citeSites = new WeakMap();
const headsOf = new WeakMap();
const once = (cache, m, make) => {
  if (!cache.has(m)) cache.set(m, make());
  return cache.get(m);
};

/** Each @key a citation in `m` names: { key, start, end }, from the @ to the key's end. */
function citationSites(m) {
  const sites = [];
  let last;
  for (const { at } of citations(m.doc)) {
    // citations gives one row per key; a code node's keys come together, and are read once.
    if (at === last) continue;
    last = at;
    const start = m.at.get(docPointer(m.doc, `${at}/value`));
    if (start === undefined || m.body[start] !== '"') continue;
    const units = unitOffsets(m.body, start);
    const value = JSON.parse(m.body.slice(start, valueEnd(m.body, start)));
    // From the @ before the key to its end.
    for (const { key, index } of citedKeys(value)) sites.push({ key, start: units[index - 1] + m.shift, end: units[index + key.length] + m.shift });
  }
  return sites;
}

/** On a cited @key: every @key citing it (Read); else null. */
function citationHighlights(m, offset, mark) {
  const sites = once(citeSites, m, () => citationSites(m));
  const hit = sites.find((s) => offset >= s.start && offset <= s.end);
  return hit ? sites.filter((s) => s.key === hit.key).map((s) => mark(s, READ)) : null;
}

/** On a tag: each use of it, or of a tag nested under it, the tag's own part only (Read); else null. */
function tagHighlights(text, position, m, mark) {
  const t = tagAt(text, position, m);
  if (!t) return null;
  const out = [];
  for (const u of tagsOf(m.doc)) {
    if (u.tag !== t.tag && !u.tag.startsWith(`${t.tag}/`)) continue;
    const start = m.at.get(u.meta ? `${u.at}/${u.index}` : `${u.at}/${typeof u.node.name === 'string' ? 'name' : 'attrs/name'}`);
    if (start === undefined) continue;
    const end = valueEnd(m.body, start);
    // A name written with escapes is marked whole, as rename reads it.
    const plain = m.body.slice(start, end) === JSON.stringify(u.tag);
    out.push(mark({ start: start + 1 + m.shift, end: (plain ? start + 1 + t.tag.length : end - 1) + m.shift }, READ));
  }
  return out;
}

/** On a #link, a block id or a heading: the block's id and heading text (Text) and each #link to it (Read); else null. */
function anchorHighlights(m, text, position, offset, mark) {
  const span = (pointer) => {
    const s = m.at.get(docPointer(m.doc, pointer));
    return s === undefined ? null : { start: s + m.shift, end: valueEnd(m.body, s) + m.shift };
  };
  const heads = once(headsOf, m, () => outline(m.blocks));
  const site = siteAt(m, text, position);
  let path = site?.path;
  if (!site) {
    // The innermost heading the cursor is in: the last one starting at or before it that holds it.
    for (const h of heads) {
      const s = m.at.get(docPointer(m.doc, h.path));
      if (s === undefined || s + m.shift > offset) continue;
      if (offset < valueEnd(m.body, s) + m.shift) path = h.path;
    }
  }
  if (path === undefined) return null;
  const id = m.ids.find((i) => i.path === path);
  // A heading's own words: its "text" string, else the whole block.
  const isHead = heads.some((h) => h.path === path);
  const words = isHead ? span(`${path}/text`) : null;
  const head = !isHead ? null : words && m.body[words.start - m.shift] === '"' ? words : span(path);
  return [...[head, id].filter(Boolean).map((s) => mark(s, TEXT)), ...m.links.filter((l) => l.file === null && resolve(m, l.anchor, l.wiki) === path).map((l) => mark(l, READ))];
}

// The last text read, with its footnotes and model. The editor asks again on each cursor move, mostly in a doc
// that has not changed, and reading a 5,000-block doc (parse, offsets, model) cost more than finding the highlights.
let lastRead = { text: null };
function readOf(text) {
  if (lastRead.text === text) return lastRead;
  const read = parseText(text);
  // One read for the footnote, tag and anchor paths: each parsed the text and found its offsets on its own.
  const parsed = read && { ...read, at: pointerOffsets(read.body), starts: lineStarts(text) };
  lastRead = { text, notes: parsed && footnoteSites(text, parsed), m: parsed && model(text, parsed) };
  return lastRead;
}

/** The DocumentHighlights at `position` in a doc's text: its target (Text) and every reference to it (Read); [] for none. */
export function documentHighlights(text, position) {
  const { notes: f, m } = readOf(text);
  const notes = footnoteHighlights(text, position, f);
  if (notes) return notes;
  if (!m) return [];
  const offset = offsetAt(text, m.starts, position);
  const mark = (s, kind) => ({ range: m.range(s.start, s.end), kind });
  return citationHighlights(m, offset, mark) ?? tagHighlights(text, position, m, mark) ?? anchorHighlights(m, text, position, offset, mark) ?? [];
}
