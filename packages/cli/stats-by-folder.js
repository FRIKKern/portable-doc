// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --by folder`: the docs, words, headings, links, images and reading time of each
// folder of a docs tree, at a depth under the folders given, so a team sees which area grows.

import path from 'node:path';
import { minutes } from './doc-stats.js';
import { shown } from './words.js';

const KEYS = ['docs', 'words', 'headings', 'links', 'images'];
const zero = () => Object.fromEntries(KEYS.map((k) => [k, 0]));
const add = (sum, s) => {
  for (const k of KEYS) sum[k] += s[k];
  return sum;
};
const minus = (a, b) => Object.fromEntries(KEYS.map((k) => [k, a[k] - b[k]]));
const byName = (a, b) => (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0);

/** The folder `file` counts under: its folder `depth` levels below the first of `roots` holding it, else its own folder. */
export function folderOf(file, roots, depth) {
  for (const root of roots) {
    const rel = path.relative(root, file);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) continue;
    return path.join(root, ...path.dirname(rel).split(path.sep).filter((p) => p !== '.').slice(0, depth));
  }
  return path.dirname(file);
}

/** Group `list` by `key(item)`: a Map of folder to items, in the order first met. */
function grouped(list, key) {
  const groups = new Map();
  for (const item of list) {
    const k = shown(key(item));
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }
  return groups;
}

/** The top author of `files` by the words `lists` (file → ranked authors) give them: { name, words } or null. */
function topAuthor(files, lists) {
  const words = new Map();
  for (const f of files) for (const a of lists.get(f) ?? []) words.set(a.author, (words.get(a.author) ?? 0) + a.words);
  const [name, n] = [...words].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0] ?? [];
  return name === undefined ? null : { name, words: n };
}

/**
 * Each folder's counts of `docs` (each with `file`, its path as read, and the counts), most words first
 * (ties by folder name): { folders: [{ folder, docs, words, minutes, headings, links, images, author? }], total }.
 * With `lists` (--authors: file → ranked authors), each folder gains its top author.
 */
export function folderStats(docs, roots, depth, lists) {
  const folders = [...grouped(docs, (d) => folderOf(d.file, roots, depth))].map(([folder, list]) => {
    const s = list.reduce((sum, d) => add(sum, { ...d, docs: 1 }), zero());
    return { folder, docs: s.docs, words: s.words, minutes: minutes(s.words), headings: s.headings, links: s.links, images: s.images, ...(lists ? { author: topAuthor(list.map((d) => d.file), lists) } : {}) };
  });
  folders.sort((a, b) => b.words - a.words || byName(a, b));
  const t = folders.reduce(add, zero());
  return { folders, total: { docs: t.docs, words: t.words, minutes: minutes(t.words), headings: t.headings, links: t.links, images: t.images } };
}

/** The --since rows of statsSince, summed per folder: { folders: [{ folder, then, now, delta }], total }, most words now first. */
export function folderSince({ rows, total }, roots, depth) {
  const folders = [...grouped(rows, (d) => folderOf(d.file, roots, depth))].map(([folder, list]) => {
    const then = list.reduce((sum, d) => (d.then ? add(sum, { ...d.then, docs: 1 }) : sum), zero());
    const now = list.reduce((sum, d) => (d.now ? add(sum, { ...d.now, docs: 1 }) : sum), zero());
    return { folder, then, now, delta: minus(now, then) };
  });
  folders.sort((a, b) => b.now.words - a.now.words || byName(a, b));
  return { folders, total };
}

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const by = (a) => (a === undefined ? '' : a === null ? ', no author' : `, top author ${shown(a.name)} (${counted(a.words, 'word')})`);
const countLine = (name, s) =>
  `${name}: ${counted(s.docs, 'doc')}, ${counted(s.words, 'word')}, ${counted(s.headings, 'heading')}, ${counted(s.links, 'link')}, ${counted(s.images, 'image')}, ${s.minutes} min read${by(s.author)}\n`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const change = (d, k) => `${d.then[k]} → ${d.now[k]} (${signed(d.delta[k])})`;
const sinceLine = (name, d) => `${name}: ${KEYS.map((k) => `${k} ${change(d, k)}`).join(', ')}\n`;

/** The text: one line per folder, then the total line; with `since`, each then → now (delta). */
export function folderLines({ folders, total }, since) {
  if (since) return folders.map((f) => sinceLine(f.folder, f)).join('') + sinceLine('total', total);
  return folders.map((f) => countLine(f.folder, f)).join('') + countLine('total', total);
}

// A table cell: one line, no column break.
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const row = (cells) => `| ${cells.join(' | ')} |\n`;
const COLUMNS = ['docs', 'words', 'minutes', 'headings', 'links', 'images'];
const authorCell = (a) => (a ? `${cell(shown(a.name))} (${a.words})` : '');

/** The same as a Markdown table, a bold Total row last. */
export function folderTable({ folders, total }, since) {
  if (since) {
    const head = row(['Folder', 'Docs', 'Words', 'Headings', 'Links', 'Images']) + row(['---', '---:', '---:', '---:', '---:', '---:']);
    return head + folders.map((f) => row([cell(f.folder), ...KEYS.map((k) => change(f, k))])).join('') + row(['**Total**', ...KEYS.map((k) => change(total, k))]);
  }
  const more = folders.some((f) => f.author !== undefined);
  const head = row(['Folder', 'Docs', 'Words', 'Minutes', 'Headings', 'Links', 'Images', ...(more ? ['Top author'] : [])]) + row(['---', ...COLUMNS.map(() => '---:'), ...(more ? ['---'] : [])]);
  const body = folders.map((f) => row([cell(f.folder), ...COLUMNS.map((k) => f[k]), ...(more ? [authorCell(f.author)] : [])])).join('');
  return head + body + row(['**Total**', ...COLUMNS.map((k) => total[k]), ...(more ? [''] : [])]);
}
