// SPDX-License-Identifier: Apache-2.0
// The Markdown output of `portable-doc stats --markdown`: the counts as a table to paste into a PR or a wiki.

import { shown } from './words.js';

// A table cell: one line, no column break.
export const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const row = (cells) => `| ${cells.join(' | ')} |\n`;
const COLUMNS = ['words', 'minutes', 'blocks', 'headings', 'links', 'images'];
const counts = (s) => COLUMNS.map((k) => s[k]);
const heading = (s) => (s.heading === null ? '(intro)' : s.heading === '' ? '(no text)' : shown(s.heading));
// With --readability: sentences, words a sentence, the longest sentence and its block, and the score; empty for the total.
const readable = (r) =>
  !r ? ['', '', '', ''] : [r.sentences, r.averageWords, r.sentences ? `${r.longestWords} at ${cell(shown(r.longestPath))}` : '', r.sentences ? `${r.measure} ${r.score}` : ''];
// A section under its doc: indented, with its words, minutes and blocks; it has no headings, links or images column.
const sectionRow = (s, more) => row([`&emsp;${cell(heading(s))}`, s.words, s.minutes, s.blocks, '', '', '', ...(more ? readable(s.readability) : [])]);

/**
 * `docs` (each with `file`, the counts and, with --sections, `sections`) as a Markdown table,
 * one row per doc, its sections under it; then `total` as a bold row, when given. With
 * `more` (--readability), four more columns: Sentences, Words a sentence, Longest and Score.
 */
export function statsTable(docs, total, more = false) {
  const extra = more ? ['Sentences', 'Words a sentence', 'Longest', 'Score'] : [];
  let out = row(['File', 'Words', 'Minutes', 'Blocks', 'Headings', 'Links', 'Images', ...extra]) + row(['---', ...COLUMNS.map(() => '---:'), ...extra.map((x) => (x === 'Longest' || x === 'Score' ? '---' : '---:'))]);
  const end = (s) => (more ? readable(s.readability) : []);
  for (const d of docs) out += row([cell(d.file), ...counts(d), ...end(d)]) + (d.sections ? d.sections.map((s) => sectionRow(s, more)).join('') : '');
  if (total) out += row(['**Total**', ...counts(total), ...end(total)]);
  return out;
}
