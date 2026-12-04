// SPDX-License-Identifier: Apache-2.0
// Footnotes in `portable-doc lsp`: after each [n] marker in a text value an inlay hint with the opening
// words of note n in the doc's footnote block, or "no note"; definition on a marker goes to its note, and
// references on a note list its markers. Markers and the block are found as the writers read them
// (footnoteMarkers and footnoteBlock in @portable-doc/text): code and the notes' own words hold no marker.
// A doc with no footnote block gets none of this, so a plain "[1]" in a doc without notes is left alone;
// a doc over MAX_DOC_BYTES gets none either, and hints are made only inside the requested range.

import { footnoteBlock, footnoteMarkers } from '@portable-doc/text';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { clip } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Each decoded UTF-16 unit of the JSON string at `start` (its opening quote) as its offset in `body`, plus the closing quote's. */
export function unitOffsets(body, start) {
  const out = [];
  let i = start + 1;
  while (i < body.length && body[i] !== '"') {
    out.push(i);
    i += body[i] !== '\\' ? 1 : body[i + 1] === 'u' ? 6 : 2;
  }
  out.push(i);
  return out;
}

/**
 * A doc's footnotes: { starts, markers, notes }, each marker { n, start, end } (offsets in `text`, the
 * brackets included) and notes[n - 1] { text, start, end } for note n; null for bad JSON, a doc over the
 * size limit or one with no footnote block. `read` is the text already read ({ body, shift, doc }, with its
 * pointer offsets `at` and line `starts` when known), so a caller that reads the doc anyway parses it once.
 */
export function footnoteSites(text, read) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = read ?? parseText(text);
  if (!parsed) return null;
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : undefined;
  const found = footnoteBlock(blocks);
  if (!found) return null;
  const at = parsed.at ?? pointerOffsets(body);
  const notes = found.block.notes.map((note, i) => {
    const start = at.get(docPointer(doc, `/blocks/${found.index}/notes/${i}`));
    const words = isMap(note) && typeof note.text === 'string' ? note.text.trim().replace(/\s+/g, ' ') : '';
    return { text: words, start: start + shift, end: valueEnd(body, start) + shift };
  });
  // footnoteMarkers names each marker's text node; its place in the node's value is the next [n] from the last one.
  const markers = [];
  let node = null;
  for (const { n, at: pointer } of footnoteMarkers(blocks)) {
    if (node?.pointer !== pointer) {
      const start = at.get(docPointer(doc, `${pointer}/value`));
      if (start === undefined || body[start] !== '"') continue;
      node = { pointer, units: unitOffsets(body, start), value: JSON.parse(body.slice(start, valueEnd(body, start))), from: 0 };
    }
    const index = node.value.indexOf(`[${n}]`, node.from);
    if (index === -1) continue;
    node.from = index + `[${n}]`.length;
    markers.push({ n, start: node.units[index] + shift, end: node.units[node.from] + shift });
  }
  return { starts: parsed.starts ?? lineStarts(text), markers, notes };
}

/** The footnote inlay hints of a doc's text whose markers end inside `range`: note n's first 60 characters, or "no note". */
export function footnoteHints(text, range) {
  const f = footnoteSites(text);
  if (!f) return [];
  const from = offsetAt(text, f.starts, range?.start ?? { line: 0, character: 0 });
  const to = range?.end ? offsetAt(text, f.starts, range.end) : text.length;
  return f.markers
    .filter((m) => m.end >= from && m.end <= to)
    .map((m) => {
      const note = f.notes[m.n - 1];
      return { position: positionAt(f.starts, m.end), label: note ? clip(note.text, 60) || 'empty note' : 'no note', paddingLeft: true };
    });
}

const rangeOf = (f, p) => ({ start: positionAt(f.starts, p.start), end: positionAt(f.starts, p.end) });

/** On a [n] marker, the place of note n: a Location; null off a marker or for a missing note. */
export function footnoteDefinition(text, uri, position) {
  const f = footnoteSites(text);
  if (!f) return null;
  const offset = offsetAt(text, f.starts, position);
  const marker = f.markers.find((m) => offset >= m.start && offset <= m.end);
  const note = marker && f.notes[marker.n - 1];
  return note ? { uri, range: rangeOf(f, note) } : null;
}

/** On note n in the footnote block, each [n] marker, and the note itself when `declaration`; null off a note. */
export function footnoteReferences(text, uri, position, declaration = false) {
  const f = footnoteSites(text);
  if (!f) return null;
  const offset = offsetAt(text, f.starts, position);
  const i = f.notes.findIndex((note) => offset >= note.start && offset <= note.end);
  if (i === -1) return null;
  const places = [...(declaration ? [f.notes[i]] : []), ...f.markers.filter((m) => m.n === i + 1)];
  return places.map((p) => ({ uri, range: rangeOf(f, p) }));
}
