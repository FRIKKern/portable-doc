// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --by tag|kind|owner`: the docs' words, reading minutes and sections summed per tag
// (meta.tags and #tag nodes), kind (meta.kind, else portable-doc.json's kinds match) or owner (meta.owner),
// so a team sees which topics or owners carry the most docs and which are thin.

import { minutes } from './doc-stats.js';
import { tagsOf } from './tags-core.js';
import { shown } from './words.js';

export const GROUPS = ['tag', 'kind', 'owner'];
export const NONE = '(none)';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const names = (v) => [v].flat().filter((x) => typeof x === 'string' && x.trim() !== '').map((x) => x.trim());

/** The groups `doc` counts under for `by`, each once; [NONE] with none. `matched` is the kind its path matches. */
export function groupsOf(by, doc, matched) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const list = by === 'tag' ? [...tagsOf(doc)].map((t) => t.tag.trim()).filter(Boolean) : by === 'kind' ? names(meta.kind ?? matched).slice(0, 1) : names(meta.owner);
  return list.length ? [...new Set(list)] : [NONE];
}

const sum = (list) => {
  const words = list.reduce((n, d) => n + d.words, 0);
  return { docs: list.length, words, minutes: minutes(words), sections: list.reduce((n, d) => n + d.sections, 0) };
};

/** `items` ({ groups, words, sections }) summed per group: [{ group, docs, words, minutes, sections }], most words first, ties by name. */
export function groupRows(items) {
  const groups = new Map();
  for (const item of items) for (const g of item.groups) groups.set(g, [...(groups.get(g) ?? []), item]);
  return [...groups].map(([group, list]) => ({ group, ...sum(list) })).sort((a, b) => b.words - a.words || (a.group < b.group ? -1 : a.group > b.group ? 1 : 0));
}

/** The sum of every doc, each once. */
export const groupTotal = (items) => sum(items);

/** Whether a doc counts under more than one group, so the groups add up to more than the total. */
export const overlaps = (rows, total) => rows.reduce((n, r) => n + r.docs, 0) > total.docs;

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const COLUMNS = ['docs', 'words', 'minutes', 'sections'];
const overlapNote = (by) => `note: a doc with more than one ${by} counts under each, so the ${by}s add up to more than the total\n`;

/** The text: one line per group, the total line, then a note when the groups overlap. */
export const groupLines = (by, rows, total) =>
  [...rows.map((r) => ({ ...r, name: shown(r.group) })), { ...total, name: 'total' }]
    .map((r) => `${r.name}: ${counted(r.docs, 'doc')}, ${counted(r.words, 'word')}, ${r.minutes} min read, ${counted(r.sections, 'section')}\n`)
    .join('') + (overlaps(rows, total) ? overlapNote(by) : '');

const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const tableRow = (cells) => `| ${cells.join(' | ')} |\n`;

/** The same as a Markdown table, a bold Total row last, then the note. */
export const groupTable = (by, rows, total) =>
  tableRow([by[0].toUpperCase() + by.slice(1), 'Docs', 'Words', 'Minutes', 'Sections']) +
  tableRow(['---', ...COLUMNS.map(() => '---:')]) +
  rows.map((r) => tableRow([cell(shown(r.group)), ...COLUMNS.map((k) => r[k])])).join('') +
  tableRow(['**Total**', ...COLUMNS.map((k) => total[k])]) +
  (overlaps(rows, total) ? `\n${overlapNote(by)}` : '');
