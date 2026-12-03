// SPDX-License-Identifier: Apache-2.0
// Footnotes in `portable-doc lsp`: after each [n] marker in a text value the opening words of note n
// of the doc's footnote block, or "no note" when the block has no note n; go to definition on a marker
// opens its note, and references on a note (or a marker) lists every marker of that note. Markers and
// the block are found as import writes them (footnote-import.js). A doc with no footnote block gets
// nothing, so a bracketed number in plain words is left alone. Only hints inside the requested range
// are made, and a doc over MAX_DOC_BYTES gets none.

import { footnoteNotes, numberedMarkers } from '@portable-doc/text';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { clip } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const escapeKey = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

/** The strings a reader reads as words: each "text", and the "value" of a text node (not a code node's); none inside the block at `skip`. */
function texts(value, pointer, skip, out) {
  if (pointer === skip) return;
  if (Array.isArray(value)) value.forEach((v, i) => texts(v, `${pointer}/${i}`, skip, out));
  if (!isMap(value)) return;
  for (const [key, v] of Object.entries(value)) {
    const here = `${pointer}/${escapeKey(key)}`;
    if (typeof v !== 'string') texts(v, here, skip, out);
    else if (key === 'text' || (key === 'value' && value.type === 'text')) out.push({ pointer: here, value: v });
  }
}

/** Where each UTF-16 unit of the JSON string starting at `start` (its quote) sits in `body`, and last its closing quote: escapes take more than one. */
function places(body, start) {
  const at = [];
  let i = start + 1;
  while (i < body.length && body[i] !== '"') {
    at.push(i);
    i += body[i] !== '\\' ? 1 : body[i + 1] === 'u' ? 6 : 2;
  }
  at.push(i);
  return at;
}

/** A doc's footnote markers and notes with their offsets in `text`; null for bad JSON, a file that is not a doc, one too big or one with no footnote block. */
function footnoteModel(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const block = footnoteNotes(blocks);
  if (!block) return null;
  const root = Array.isArray(doc) ? '' : '/blocks';
  const offsets = pointerOffsets(body);
  const strings = [];
  texts(blocks, root, `${root}/${block.at}`, strings);
  const markers = [];
  for (const s of strings) {
    const found = numberedMarkers(s.value);
    const start = offsets.get(s.pointer);
    if (!found.length || start === undefined) continue;
    const at = places(body, start);
    for (const k of found) markers.push({ n: k.n, start: at[k.start] + shift, end: at[k.end] + shift });
  }
  const notes = block.notes.map((note, i) => {
    const start = offsets.get(`${root}/${block.at}/notes/${i}`);
    const words = isMap(note) && typeof note.text === 'string' ? note.text.trim().replace(/\s+/g, ' ') : '';
    return start === undefined ? null : { start: start + shift, end: valueEnd(body, start) + shift, words };
  });
  const starts = lineStarts(text);
  const range = (s) => ({ start: positionAt(starts, s.start), end: positionAt(starts, s.end) });
  return { markers, notes, starts, range };
}

/** The footnote hints of a doc's text whose places fall inside `range`: each marker's note opening, or "no note". */
export function footnoteHints(text, range) {
  const m = footnoteModel(text);
  if (!m) return [];
  const from = offsetAt(text, m.starts, range?.start ?? { line: 0, character: 0 });
  const to = range?.end ? offsetAt(text, m.starts, range.end) : text.length;
  const hints = [];
  for (const k of m.markers) {
    if (k.end < from || k.end > to) continue;
    const note = m.notes[k.n - 1];
    const label = !note ? 'no note' : note.words ? clip(note.words, 60) : 'empty note';
    hints.push({ position: positionAt(m.starts, k.end), label, paddingLeft: true });
  }
  return hints;
}

/** The note number `position` is on, a marker's (with that marker) or a note's, with the model; else null. */
function siteAt(text, position) {
  const m = footnoteModel(text);
  if (!m) return null;
  const offset = offsetAt(text, m.starts, position);
  const inside = (s) => s && offset >= s.start && offset <= s.end;
  const marker = m.markers.find(inside);
  if (marker) return { m, n: marker.n, marker };
  const at = m.notes.findIndex(inside);
  return at < 0 ? null : { m, n: at + 1 };
}

/** The location of note n when `position` is on an [n] marker that has one; else null. */
export function footnoteDefinition(text, uri, position) {
  const site = siteAt(text, position);
  const note = site?.marker && site.m.notes[site.n - 1];
  return note ? { uri, range: site.m.range(note) } : null;
}

/** Every [n] marker of the note `position` is on (the note, or one of its markers), with the note itself when `declaration`. */
export function footnoteReferences(text, uri, position, declaration = false) {
  const site = siteAt(text, position);
  if (!site) return [];
  const note = site.m.notes[site.n - 1];
  const places = [...(declaration && note ? [note] : []), ...site.m.markers.filter((k) => k.n === site.n)];
  return places.map((p) => ({ uri, range: site.m.range(p) }));
}
