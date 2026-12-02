// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder>` of a Notion export (Markdown & CSV): each file and folder name ends
// in the page's 32-character hex id, `Setup 0123…cdef.md`, and a page's subpages sit in a folder of
// its name. Each such name is written as a slug of its words, `setup.json`, `-2`, `-3` when two
// would meet; links between the pages follow (import-links.js) and each doc's title is its name.

import path from 'node:path';
import { slug } from './anchors.js';

/** Notion's id at the end of a file or folder name, after a space. */
export const NOTION_ID = /\s+[0-9a-f]{32}$/i;
const NOTE_END = /\.(?:md|markdown|ipynb|html?)$/i;

/** Whether `notes` (paths under `folder`) look like a Notion export: some file or folder name ends in an id. */
export const isNotionExport = (folder, notes) =>
  notes.some((note) => path.relative(folder, note).replace(NOTE_END, '').split(path.sep).some((part) => NOTION_ID.test(part)));

/** A name's words without Notion's id, as a doc's title. */
export const notionTitle = (name) => name.replace(NOTE_END, '').replace(NOTION_ID, '').trim();

/**
 * Each note of `notes` (sorted, under `folder`) to the doc it writes under `outFolder`, as a Map by
 * resolved path: a name with an id becomes a slug of its words (`page` when it has none), any other
 * keeps its own; a name already taken in its folder (any case) gets `-2`, `-3`.
 */
export function notionTargets(folder, notes, outFolder) {
  const taken = new Map();
  const claim = (dir, name, end) => {
    const used = taken.get(dir) ?? taken.set(dir, new Set()).get(dir);
    let out = name;
    for (let n = 2; used.has(`${out}${end}`.toLowerCase()); n++) out = `${name}-${n}`;
    used.add(`${out}${end}`.toLowerCase());
    return `${out}${end}`;
  };
  const named = (part) => (NOTION_ID.test(part) ? slug(notionTitle(part)) || 'page' : part);
  const dirs = new Map();
  const dirOf = (rel) => {
    if (rel === '.' || rel === '') return '';
    if (!dirs.has(rel)) {
      const parent = dirOf(path.dirname(rel));
      dirs.set(rel, path.join(parent, claim(parent, named(path.basename(rel)), '')));
    }
    return dirs.get(rel);
  };
  const out = new Map();
  for (const note of notes) {
    const rel = path.relative(folder, note);
    const dir = dirOf(path.dirname(rel));
    out.set(path.resolve(note), path.join(outFolder, dir, claim(dir, named(path.basename(rel).replace(NOTE_END, '')), '.json')));
  }
  return out;
}

const blankCell = (cell) => cell.every((n) => n.type === 'text' && !String(n.value).trim());

/**
 * A Notion page's doc made tidy, as a new doc: its title the page's name without the id (unless it has
 * one), and a table of only empty cells right after its first heading (Notion's empty properties)
 * dropped, with one notion_properties_dropped notice; later notices' paths move up one.
 */
export function tidyNotionDoc(given, notices, note) {
  const title = given.title === undefined ? notionTitle(path.basename(note)) : '';
  const doc = title ? { title, ...given } : given;
  const at = doc.blocks[0]?.type === 'heading' ? 1 : 0;
  const props = doc.blocks[at];
  if (props?.type !== 'table' || !props.rows.every((row) => row.every(blankCell))) return doc;
  doc.blocks.splice(at, 1);
  for (const n of notices) {
    if (typeof n.path === 'string') n.path = n.path.replace(/^\/blocks\/(\d+)/, (whole, i) => (Number(i) > at ? `/blocks/${i - 1}` : whole));
  }
  notices.push({ code: 'notion_properties_dropped', path: `/blocks/${at}`, fix: 'fill the page properties in Notion before export, or leave them out' });
  return doc;
}
