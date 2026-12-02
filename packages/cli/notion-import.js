// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder> -o <folder>` on a Notion Markdown export: every page and folder name
// ends in a 32-character hex id (Setup 0123….md, Setup 0123…/). The docs are named without it, as a
// slug (setup.json, setup/), -2, -3 on a clash; titles lose it too, and an empty property table under
// the title is dropped. Database .csv files are left out, one notice for them all.

import path from 'node:path';
import { slug } from './anchors.js';
import { filesUnder } from './check.js';

const ID = /\s+[0-9a-f]{32}$/i;
const NOTE_END = /\.(?:md|markdown|ipynb|html?)$/i;
/** The code of the notice that an empty Notion property table under the title was dropped. */
export const NOTION_PROPERTIES_DROPPED = 'notion_properties_dropped';
/** The code of the one notice that a Notion export's database .csv files were not imported. */
export const NOTION_DATABASES_LEFT_OUT = 'notion_databases_left_out';

/** `name` (a file's stem or a folder's name) without Notion's id, or undefined when it has none. */
export const withoutId = (name) => (ID.test(name) ? name.replace(ID, '') : undefined);

/** Whether any note, or folder it sits in, under `folder` is named with a Notion id. */
export const isNotionExport = (folder, notes) =>
  notes.some((n) => path.relative(folder, n).split(path.sep).some((part) => withoutId(part.replace(NOTE_END, '')) !== undefined));

/**
 * Each note's doc under `outFolder` as a Map: its relative path with every Notion id taken off,
 * the part named by its slug (`page` when blank), and -2, -3 on a doc another note already took.
 * A note with no id anywhere in its path keeps its name, .json for its ending.
 */
export function notionTargets(folder, notes, outFolder) {
  const out = new Map();
  const used = new Set();
  for (const note of notes) {
    const parts = path.relative(folder, note).split(path.sep);
    const last = parts.length - 1;
    const named = parts.map((part, i) => {
      const stem = i === last ? part.replace(NOTE_END, '') : part;
      const plain = withoutId(stem);
      return plain === undefined ? stem : slug(plain) || 'page';
    });
    const base = path.join(outFolder, ...named);
    let file = `${base}.json`;
    for (let n = 2; used.has(file.toLowerCase()); n++) file = `${base}-${n}.json`;
    used.add(file.toLowerCase());
    out.set(note, file);
  }
  return out;
}

/**
 * Notion's leftovers off a page's `doc`, in place: its title without the id (the page's own name,
 * id taken off, when it has none), and an empty property table, one whose rows hold no words, right
 * after the title heading (or first), dropped with one NOTION_PROPERTIES_DROPPED notice.
 */
export function cleanPage(doc, notices, note) {
  const own = withoutId(path.basename(note).replace(NOTE_END, ''));
  if (typeof doc.title === 'string') doc.title = withoutId(doc.title) ?? doc.title;
  else if (own) doc.title = own;
  const at = doc.blocks[0]?.type === 'heading' ? 1 : 0;
  const table = doc.blocks[at];
  const words = (cells) => cells.some((cell) => JSON.stringify(cell).match(/"value":"[^"]*\S/));
  if (table?.type !== 'table' || table.rows.some(words)) return;
  doc.blocks.splice(at, 1);
  notices.push({ code: NOTION_PROPERTIES_DROPPED, path: `/blocks/${at}`, fix: 'Notion writes the page properties as this table; they are empty' });
}

/** The .csv files under `folder` (a Notion database each), sorted; none when there are none. */
export function notionDatabases(folder) {
  try {
    return filesUnder(folder, ['.csv'], '.csv');
  } catch {
    return [];
  }
}
