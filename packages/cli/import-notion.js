// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder>` on a Notion Markdown and CSV export: every file and folder name ends
// in Notion's 32-character hex id (Setup 0123….md). The docs are named without it, as a slug
// (setup.json; a clash gets -2, -3 as split's parts do), titles lose it, and the empty property
// lines Notion writes after a page's title are dropped with a notice. Links are renamed to these
// names by relinkDoc; <aside> callouts are read by the text package (`asides`).

import fs from 'node:fs';
import path from 'node:path';
import { slug } from './anchors.js';

const ID = /\s+[0-9a-f]{32}$/i;
const stem = (name) => name.replace(/\.[^.]*$/, '');

/** A name less Notion's id suffix. */
export const withoutId = (name) => name.replace(ID, '');

/** Whether any note's path under `folder` has a folder or file name ending in Notion's id. */
export const isNotionExport = (notes, folder) =>
  notes.some((note) => path.relative(folder, note).split(path.sep).some((part, i, all) => ID.test(i === all.length - 1 ? stem(part) : part)));

/** Each note to the doc it writes under `outFolder`: every name less its id, as a slug, a clash numbered. */
export function notionTargets(notes, folder, outFolder) {
  const out = new Map();
  const taken = new Set();
  const name = (part) => slug(withoutId(part)) || 'untitled';
  for (const note of notes) {
    const parts = path.relative(folder, note).split(path.sep);
    const dirs = parts.slice(0, -1).map(name);
    const base = name(stem(parts.at(-1)));
    let file;
    for (let n = 1; !file || taken.has(file.toLowerCase()); n++) file = path.join(outFolder, ...dirs, `${base}${n > 1 ? `-${n}` : ''}.json`);
    taken.add(file.toLowerCase());
    out.set(note, file);
  }
  return out;
}

const PROPERTY = /^[^\s:#|>][^:\n]{0,60}:[ \t]*$/;

/**
 * A page's Markdown less the empty property lines (Key: with no value) right after its # title,
 * blanked so notice lines still count from the page's own; with one notion_properties_dropped notice.
 */
export function dropProperties(text) {
  const lines = text.split('\n');
  const title = lines.findIndex((l) => l.trim() !== '');
  if (title === -1 || !/^#\s/.test(lines[title])) return { text, notices: [] };
  let from = title + 1;
  while (from < lines.length && lines[from].trim() === '') from++;
  let to = from;
  while (to < lines.length && PROPERTY.test(lines[to].replace(/\r$/, ''))) to++;
  if (to === from || (to < lines.length && lines[to].trim() !== '')) return { text, notices: [] };
  for (let i = from; i < to; i++) lines[i] = '';
  const notice = { code: 'notion_properties_dropped', path: '/blocks', line: from + 1, lines: to - from, fix: 'the page properties were empty; give them values in Notion to keep them' };
  return { text: lines.join('\n'), notices: [notice] };
}

/** The doc's title less Notion's id: its own, else its first level-1 heading's words, else the file's name. Its heading loses the id too. */
export function notionTitle(doc, note) {
  const first = doc.blocks[0];
  const words = first?.type === 'heading' && first.level === 1 && first.content?.length === 1 && first.content[0].type === 'text' ? first.content[0] : null;
  if (words) words.value = withoutId(words.value);
  const title = typeof doc.title === 'string' ? withoutId(doc.title) : words?.value || withoutId(stem(path.basename(note)));
  const { title: _, ...rest } = doc;
  return { title, ...rest };
}

/** One notion_database_left notice per database .csv under `folder` (folder import reads notes only). */
export function databaseNotices(folder) {
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name);
      if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
      else if (e.isFile() && /\.csv$/i.test(e.name)) found.push(at);
    }
  };
  walk(folder);
  return found.sort().map((file) => ({ code: 'notion_database_left', file, fix: 'a folder import reads notes only; import the database .csv on its own' }));
}
