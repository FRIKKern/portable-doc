// SPDX-License-Identifier: Apache-2.0
// The Markdown output of `portable-doc stats --markdown`: the counts as a table to paste into a PR or a wiki.

import { shown } from './words.js';

// A table cell: one line, no column break.
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const row = (cells) => `| ${cells.join(' | ')} |\n`;
const COLUMNS = ['words', 'minutes', 'blocks', 'headings', 'links', 'images'];
const counts = (s) => COLUMNS.map((k) => s[k]);
const heading = (s) => (s.heading === null ? '(intro)' : s.heading === '' ? '(no text)' : shown(s.heading));
// A section under its doc: indented, with its words, minutes and blocks; it has no headings, links or images column.
const sectionRow = (s) => row([`&emsp;${cell(heading(s))}`, s.words, s.minutes, s.blocks, '', '', '']);

/**
 * `docs` (each with `file`, the counts and, with --sections, `sections`) as a Markdown table,
 * one row per doc, its sections under it; then `total` as a bold row, when given.
 */
export function statsTable(docs, total) {
  let out = row(['File', 'Words', 'Minutes', 'Blocks', 'Headings', 'Links', 'Images']) + row(['---', ...COLUMNS.map(() => '---:')]);
  for (const d of docs) out += row([cell(d.file), ...counts(d)]) + (d.sections ? d.sections.map(sectionRow).join('') : '');
  if (total) out += row(['**Total**', ...counts(total)]);
  return out;
}
