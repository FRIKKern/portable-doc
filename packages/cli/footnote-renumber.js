// SPDX-License-Identifier: Apache-2.0
// format --renumber-notes (and a doc's meta.renumberNotes true): footnotes numbered by the order of their first
// [n] marker in reading order, every marker and the notes list rewritten to match, and each note no marker cites
// removed. Markers and the block are read as the writers and the lsp's footnote actions read them (footnoteBlock,
// footnoteMarkers and renumberMarkers in @portable-doc/text). A note's content, marks and id are kept; a marker
// with no note stays as written.

import { footnoteBlock, footnoteMarkers, renumberMarkers } from '@portable-doc/text';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc?.blocks);

/** Whether `doc`'s own meta asks format to renumber its notes on every run. */
export const metaRenumberNotes = (doc) => !Array.isArray(doc) && doc?.meta?.renumberNotes === true;

/**
 * Renumbers `doc`'s footnotes in place: { moved, dropped }, `moved` each [from, to] whose number changed,
 * `dropped` each { n, note } removed as no marker cites it, n its number before. A doc with no footnote block
 * (where a [1] is plain words) is left as it is. The footnote block goes when no note is left.
 */
export function renumberNotes(doc) {
  const blocks = blocksOf(doc);
  const found = Array.isArray(blocks) ? footnoteBlock(blocks) : null;
  if (!found) return { moved: [], dropped: [] };
  const notes = found.block.notes;
  const order = [];
  for (const { n } of footnoteMarkers(blocks)) if (n <= notes.length && !order.includes(n)) order.push(n);
  const dropped = notes.map((note, i) => ({ n: i + 1, note })).filter((d) => !order.includes(d.n));
  const moved = order.map((n, i) => [n, i + 1]).filter(([from, to]) => from !== to);
  if (!moved.length && !dropped.length) return { moved, dropped };
  renumberMarkers(blocks, new Map(moved));
  found.block.notes = order.map((n) => notes[n - 1]);
  if (!found.block.notes.length) blocks.splice(found.index, 1);
  return { moved, dropped };
}

/** A dropped note's words for stderr: its text, cut to 60 characters. */
export function noteWords(note) {
  const flat = (typeof note?.text === 'string' ? note.text : '').replace(/\s+/g, ' ').trim();
  return flat.length > 60 ? `${flat.slice(0, 59)}…` : flat;
}

/** The lines format prints under a doc's name for each marker moved, and for each note removed (on stderr when it is). */
export const movedLines = ({ moved }) => moved.map(([from, to]) => `  [${from}] -> [${to}]\n`).join('');
export const droppedLines = ({ dropped }) => dropped.map((d) => `  note ${d.n} removed, as no marker cites it${noteWords(d.note) ? `: ${noteWords(d.note)}` : ''}\n`).join('');
