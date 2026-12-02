// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder> -o <folder>` on a Notion Markdown export: every page and folder name
// ends in a 32-character hex id (Setup 0123….md, Guide 0123…/), dropped from the docs' names, which
// are slugs as split names its parts (setup.json, guide/intro.json; -2, -3 when two would clash).

import fs from 'node:fs';
import path from 'node:path';
import { slug } from './anchors.js';

const ID = /[ _-]+[0-9a-f]{32}$/i;
/** The code of the notice that Notion's empty property table after the title was dropped. */
export const NOTION_PROPERTIES_DROPPED = 'notion_properties_dropped';

/** A file or folder name without Notion's id: Setup 0123… gives Setup. */
export const withoutId = (name) => name.replace(ID, '');

/** Whether any note under `folder` (or a folder on its way) carries Notion's id at the end of its name. */
export const isNotionExport = (notes, folder) =>
  notes.some((note) => path.relative(folder, note).replace(/\.[^./\\]+$/, '').split(path.sep).some((part) => ID.test(part)));

/**
 * Each note's doc under `outFolder` as a Map: every part of its path without the id, as a slug (a
 * folder `page` when nothing is left), the note's ending .json; a name already taken gets -2, -3.
 */
export function notionTargets(notes, folder, outFolder) {
  const taken = new Set();
  const out = new Map();
  for (const note of notes) {
    const parts = path.relative(folder, note).split(path.sep);
    const stem = parts.pop().replace(/\.[^.]+$/, '');
    const dirs = parts.map((p) => slug(withoutId(p)) || 'page');
    const base = slug(withoutId(stem)) || 'page';
    let name = path.join(...dirs, `${base}.json`);
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = path.join(...dirs, `${base}-${n}.json`);
    taken.add(name.toLowerCase());
    out.set(note, path.join(outFolder, name));
  }
  return out;
}

// Inline content's words: each span's value, a link's children within.
const flattenText = (content) => content.map((s) => (typeof s?.value === 'string' ? s.value : Array.isArray(s?.children) ? flattenText(s.children) : '')).join('');

const blankCell = (cell) => !Array.isArray(cell) || !flattenText(cell).trim();

/**
 * A Notion page's doc made plain, as a new doc: its title the first # heading's words (else the file's
 * name) without the id, and an empty property table right after that heading (no row with a value
 * past its first cell) dropped, with one NOTION_PROPERTIES_DROPPED notice.
 */
export function notionDoc(doc, notices, note) {
  const first = doc.blocks[0];
  const heading = first?.type === 'heading' && first.level === 1 ? flattenText(first.content).trim() : '';
  const title = typeof doc.title === 'string' && doc.title.trim() ? doc.title : heading || withoutId(path.basename(note, path.extname(note)));
  const at = heading ? 1 : 0;
  const table = doc.blocks[at];
  const empty = table?.type === 'table' && Array.isArray(table.rows) && table.rows.every((row) => row.slice(1).every(blankCell));
  if (empty) notices.push({ code: NOTION_PROPERTIES_DROPPED, path: `/blocks/${at}`, fix: 'Notion wrote the page properties as a table with no values; it was left out' });
  const rest = { ...doc };
  delete rest.title;
  return { title: withoutId(title.trim()), ...rest, blocks: empty ? doc.blocks.filter((b) => b !== table) : doc.blocks };
}

/** Notion's database .csv files under `folder` (dot folders and node_modules skipped), sorted. */
export function notionDatabases(folder) {
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
      } else if (/\.csv$/i.test(e.name)) found.push(at);
    }
  };
  walk(folder);
  return found.sort();
}
