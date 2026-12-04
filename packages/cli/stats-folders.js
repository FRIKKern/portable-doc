// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --by folder`: the docs' counts summed per folder, cut at --depth N under each folder
// given, so a team sees which area of a docs tree is growing and which is left alone.

import path from 'node:path';
import { shown } from './words.js';

const KEYS = ['words', 'headings', 'links', 'images'];

/**
 * The folder `file` is counted under: the given folder (of `roots`) that holds it, with up to `levels`
 * of the folders below it; a doc nearer the top stays in the deepest folder it has. A file given on its
 * own, under no root, is counted under its own folder.
 */
export function folderOf(file, roots, levels) {
  for (const root of roots) {
    const rel = path.relative(root, file);
    if (!rel || path.isAbsolute(rel) || rel.split(path.sep)[0] === '..') continue;
    const parts = path.dirname(rel).split(path.sep).filter((p) => p !== '.');
    return path.join(root, parts.slice(0, levels).join(path.sep));
  }
  return path.dirname(file);
}

const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** `items` ({ folder, ... }) in groups by folder: [[folder, items]], most `words(items)` first, ties by name. */
export function grouped(items, words) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.folder)) groups.set(item.folder, []);
    groups.get(item.folder).push(item);
  }
  return [...groups].sort((a, b) => words(b[1]) - words(a[1]) || order(a[0], b[0]));
}

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const COLUMNS = ['docs', 'words', 'headings', 'links', 'images', 'minutes'];

/** The text: one line per folder, then the total line. */
export const folderLines = (rows, total) =>
  [...rows.map((r) => ({ ...r, name: shown(r.folder) })), { ...total, name: 'total' }]
    .map((r) => `${r.name}: ${counted(r.docs, 'doc')}, ${counted(r.words, 'word')}, ${counted(r.headings, 'heading')}, ${counted(r.links, 'link')}, ${counted(r.images, 'image')}, ${r.minutes} min read\n`)
    .join('');

// A table cell: one line, no column break.
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const tableRow = (cells) => `| ${cells.join(' | ')} |\n`;

/** The same as a Markdown table, a bold Total row last; `head` names the first column (Tag, Kind, Owner for stats --by). */
export const folderTable = (rows, total, head = 'Folder') =>
  tableRow([head, 'Docs', 'Words', 'Headings', 'Links', 'Images', 'Minutes']) +
  tableRow(['---', ...COLUMNS.map(() => '---:')]) +
  rows.map((r) => tableRow([cell(shown(r.folder)), ...COLUMNS.map((k) => r[k])])).join('') +
  tableRow(['**Total**', ...COLUMNS.map((k) => total[k])]);

// --since: each folder's docs, words, headings, links and images then and now.
const SINCE = ['docs', ...KEYS];
const zero = () => Object.fromEntries(SINCE.map((k) => [k, 0]));
const minus = (a, b) => Object.fromEntries(SINCE.map((k) => [k, a[k] - b[k]]));

/** stats --since rows (every doc, `all`) summed per folder: [{ folder, then, now, delta }], most words now first. */
export function sinceFolders(rows, roots, levels) {
  const items = rows.map((d) => ({ ...d, folder: folderOf(d.file, roots, levels) }));
  const side = (list, k) => {
    const t = zero();
    for (const d of list.filter((r) => r[k])) {
      t.docs++;
      for (const key of KEYS) t[key] += d[k][key];
    }
    return t;
  };
  return grouped(items, (list) => side(list, 'now').words).map(([folder, list]) => {
    const then = side(list, 'then');
    const now = side(list, 'now');
    return { folder, then, now, delta: minus(now, then) };
  });
}

const signed = (n) => (n > 0 ? `+${n}` : String(n));
const change = (r, k) => `${r.then[k]} → ${r.now[k]} (${signed(r.delta[k])})`;

/** --since's text: one line per folder, then the total line. */
export const sinceFolderLines = (rows, total) =>
  [...rows.map((r) => ({ ...r, name: shown(r.folder) })), { ...total, name: 'total' }].map((r) => `${r.name}: ${SINCE.map((k) => `${k} ${change(r, k)}`).join(', ')}\n`).join('');

/** --since's Markdown table, a bold Total row last. */
export const sinceFolderTable = (rows, total) =>
  tableRow(['Folder', 'Docs', 'Words', 'Headings', 'Links', 'Images']) +
  tableRow(['---', ...SINCE.map(() => '---:')]) +
  rows.map((r) => tableRow([cell(shown(r.folder)), ...SINCE.map((k) => change(r, k))])).join('') +
  tableRow(['**Total**', ...SINCE.map((k) => change(total, k))]);
