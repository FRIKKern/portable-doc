// SPDX-License-Identifier: Apache-2.0
// footnote-overuse: a section with more footnote markers than lint.maxNotesPerHundredWords per 100 words of its text, or a note
// longer than lint.maxNoteWords or than the block citing it. Most readers skip footnotes, and email and chat formats
// show them badly, so content buried there is lost. Off until lint.footnoteOveruse is true. No file or process
// access, as lint-core.js has none.

import { footnoteBlock, footnoteMarkers, toPlainText } from '@portable-doc/text';
import { isHeading } from './block-walk.js';
import { wordCount } from './doc-stats.js';

/** The most footnote markers a section may hold per 100 words of its text, unless told otherwise. */
export const MAX_PER_100_WORDS = 1;
/** The range lint.maxNotesPerHundredWords takes. */
export const PER_100_WORDS_RANGE = [0.1, 20];
/** The most words a note may hold before footnote-overuse flags it, unless told otherwise. */
export const MAX_NOTE_WORDS = 80;

// Words, as doc-stats counts them, with the [n] markers left out.
const wordsOf = (text) => wordCount(text.replace(/\[\d{1,4}\]/gu, ' '));
const blockWords = (b) => wordsOf(toPlainText([b]));
const ADVICE = 'most readers skip footnotes and email and chat formats show them badly; move the content into the text or an expandable';

// The block path `at` (a text node's pointer) sits in: the longest of `paths` it starts with.
function blockOf(at, paths) {
  let p = at;
  while (p.includes('/') && !paths.has(p)) p = p.slice(0, p.lastIndexOf('/'));
  return p;
}

/**
 * footnote-overuse, when `on` (portable-doc.json lint.footnoteOveruse): each section, from a top-level heading to
 * the next, whose [n] markers are more than `maxNotesPerHundredWords` per 100 words of its text (a section under 100 words
 * counts as 100), named at its heading (the part before the first heading at its first citing block); and each note
 * of more than `maxNoteWords` words, or of more words than every block citing it, named at the footnote block. A doc
 * with no footnote block gives none, as footnote-missing reads it. `byPath` maps each block's pointer to the block.
 */
export function footnoteOveruseProblems(blocks, byPath, on, maxNotesPerHundredWords = MAX_PER_100_WORDS, maxNoteWords = MAX_NOTE_WORDS, show = String) {
  if (on !== true) return [];
  const found = footnoteBlock(blocks);
  if (!found) return [];
  const paths = new Set(byPath.keys());
  const markers = footnoteMarkers(blocks).map((m) => ({ ...m, top: Number(m.at.split('/')[2]), block: blockOf(m.at, paths) }));
  const out = [];
  const sections = [{ heading: null, path: null, words: 0, markers: [] }];
  const sectionOf = [];
  blocks.forEach((b, i) => {
    if (b === null || typeof b !== 'object' || b.type === 'footnote') return;
    if (isHeading(b)) sections.push({ heading: toPlainText([b]).trim(), path: `/blocks/${i}`, words: 0, markers: [] });
    else sections.at(-1).words += blockWords(b);
    sectionOf[i] = sections.at(-1);
  });
  for (const m of markers) sectionOf[m.top]?.markers.push(m);
  for (const s of sections) {
    const n = s.markers.length;
    if (n <= (maxNotesPerHundredWords * Math.max(s.words, 100)) / 100) continue;
    const where = s.path === null ? 'the part before the first heading' : `the section "${show(s.heading)}"`;
    out.push({ rule: 'footnote-overuse', path: s.path ?? s.markers[0].block, message: `${where} cites ${n} footnotes in ${s.words} words, more than ${maxNotesPerHundredWords} per 100 words; ${ADVICE}` });
  }
  const notesAt = `/blocks/${found.index}`;
  const citersOf = new Map(); // note number to the paths of the blocks citing it
  for (const m of markers) citersOf.set(m.n, (citersOf.get(m.n) ?? new Set()).add(m.block));
  found.block.notes.forEach((note, i) => {
    const words = typeof note?.text === 'string' ? wordsOf(note.text) : 0;
    const citers = [...(citersOf.get(i + 1) ?? [])];
    const longest = citers.reduce((most, p) => Math.max(most, blockWords(byPath.get(p) ?? {})), 0);
    if (words > maxNoteWords) out.push({ rule: 'footnote-overuse', path: notesAt, message: `note ${i + 1} has ${words} words, more than ${maxNoteWords}; ${ADVICE}` });
    else if (citers.length > 0 && words > longest) out.push({ rule: 'footnote-overuse', path: notesAt, message: `note ${i + 1} has ${words} words, more than the ${longest} of the ${citers.length === 1 ? 'block' : 'longest block'} citing it; ${ADVICE}` });
  });
  return out;
}
