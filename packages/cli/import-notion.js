// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder>` of a Notion Markdown export: every page and folder name ends in a
// 32-character hex id (Setup 0123….md, Setup 0123…/Guide 4567….md). The docs are named without it,
// as a slug (setup.json, setup/guide.json), and the title loses it too.

import path from 'node:path';
import { slug } from './anchors.js';

const ID = / [0-9a-f]{32}$/i;
const ENDING = /\.(?:md|markdown|ipynb|html?)$/i;

// A path's segments, the last one without its ending.
const segments = (rel) => {
  const parts = rel.split(path.sep);
  parts.push(parts.pop().replace(ENDING, ''));
  return parts;
};

/** Whether any note under `folder` has Notion's id at the end of its name or of a folder on its way. */
export const isNotionExport = (folder, notes) => notes.some((note) => segments(path.relative(folder, note)).some((s) => ID.test(s)));

/**
 * Each note to the doc it imports to under `outFolder`: a name with Notion's id as the slug of the
 * rest (else `page`), any other name as written. A doc a note before it (sorted) took gets -2, -3.
 */
export function notionTargets(folder, notes, outFolder) {
  const taken = new Set();
  const out = new Map();
  for (const note of notes) {
    const base = path.join(outFolder, ...segments(path.relative(folder, note)).map((s) => (ID.test(s) ? slug(s.replace(ID, '')) || 'page' : s)));
    let to = `${base}.json`;
    for (let n = 2; taken.has(to.toLowerCase()); n++) to = `${base}-${n}.json`;
    taken.add(to.toLowerCase());
    out.set(note, to);
  }
  return out;
}

// A cell's (or any inline run's) words.
const words = (v) => (Array.isArray(v) ? v.map(words).join('') : v && typeof v === 'object' ? `${typeof v.value === 'string' ? v.value : ''}${words(v.content)}` : '');

/**
 * A Notion page's doc: its title without the id (a page with none gets its file's name without it),
 * and an empty property table right after the leading heading (no row with a value after its first
 * cell) dropped, with one notion_properties_dropped notice; the paths of later notices move up one.
 */
export function notionDoc(doc, notices, note) {
  const name = path.basename(note).replace(ENDING, '');
  const title = typeof doc.title === 'string' ? doc.title.replace(ID, '') : ID.test(name) ? name.replace(ID, '') : undefined;
  const rest = { ...doc };
  delete rest.title;
  const out = { ...(title === undefined ? {} : { title }), ...rest };
  const at = out.blocks[0]?.type === 'heading' ? 1 : 0;
  const table = out.blocks[at];
  if (table?.type === 'table' && table.rows.length && table.rows.every((row) => row.slice(1).every((cell) => !words(cell).trim()))) {
    out.blocks = out.blocks.filter((b, i) => i !== at);
    for (const n of notices) {
      const m = /^\/blocks\/(\d+)(.*)$/s.exec(n.path ?? '');
      if (m && Number(m[1]) > at) n.path = `/blocks/${Number(m[1]) - 1}${m[2]}`;
    }
    notices.push({ code: 'notion_properties_dropped', path: `/blocks/${at}`, fix: "Notion's property table had no values; it is left out" });
  }
  return out;
}
