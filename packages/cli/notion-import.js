// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder>` of a Notion export (Markdown & CSV): every file and folder name ends
// in Notion's 32-digit hex id (Setup 0123….md, a database's Tasks 0123….csv and Tasks 0123…_all.csv).
// The docs are named without it, as split names parts, and the titles lose it too.

import path from 'node:path';
import { slug } from './anchors.js';
import { filesUnder } from './check.js';
import { cellText } from './csv-import.js';
import { UsageError } from './shared.js';

const ID = /\s+[0-9a-f]{32}(?:_all)?$/i;
const ENDING = /\.(?:md|markdown|ipynb|html?|org|csv)$/i;
const stem = (file) => path.basename(file).replace(ENDING, '');

/** A name without Notion's id: `Setup 0123…` as `Setup`. */
export const withoutId = (name) => name.replace(ID, '');

/** True when some note's name, less its ending, ends in Notion's id: the folder is a Notion export. */
export const isNotionExport = (notes) => notes.some((n) => ID.test(stem(n)));

/** The export's databases: each .csv file under `folder`, sorted, or none. */
export function notionCsvs(folder) {
  try {
    return filesUnder(folder, ['.csv'], 'CSV');
  } catch (error) {
    if (error instanceof UsageError) return [];
    throw error;
  }
}

/**
 * Each note's doc path under `outFolder`, as a Map: each folder and file name below `folder` without
 * Notion's id, as a slug (as split names parts), the file's ending .json and `-2`, `-3` for a clash.
 */
export function notionTargets(notes, folder, outFolder) {
  const taken = new Set();
  const out = new Map();
  for (const note of notes) {
    const parts = path.relative(folder, note).split(path.sep);
    const file = parts.pop();
    const dirs = parts.map((p) => slug(withoutId(p)) || p);
    const base = slug(withoutId(stem(file))) || 'page';
    let name = path.join(...dirs, `${base}.json`);
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = path.join(...dirs, `${base}-${n}.json`);
    taken.add(name.toLowerCase());
    out.set(note, path.join(outFolder, name));
  }
  return out;
}

const words = (content) => (Array.isArray(content) ? content.map((n) => (typeof n?.value === 'string' ? n.value : '')).join('') : '');
// A paragraph of two or more property names with no values ("Status: Owner:"), as Notion writes a page's empty properties.
const EMPTY_PROPERTIES = /^\s*(?:[^:\s][^:]{0,39}:\s*){2,}$/;
const emptyProperties = (b) =>
  (b?.type === 'paragraph' && EMPTY_PROPERTIES.test(words(b.content))) ||
  (b?.type === 'table' && Array.isArray(b.rows) && b.rows.length > 0 && b.rows.every((r) => Array.isArray(r) && r.slice(1).every((c) => !cellText(c).trim())));

/**
 * A Notion page's doc: its title (else the file's name) without Notion's id, first, and a first
 * heading's words without it too. An empty property paragraph or table right after the title
 * heading is dropped, with one notion_properties_dropped notice; later notices' paths move up.
 */
export function notionDoc(doc, notices, note) {
  const { title, ...rest } = doc;
  const blocks = [...rest.blocks];
  const top = blocks[0]?.type === 'heading' ? blocks[0] : undefined;
  const last = top?.content?.at(-1);
  if (typeof last?.value === 'string' && ID.test(last.value)) blocks[0] = { ...top, content: [...top.content.slice(0, -1), { ...last, value: withoutId(last.value) }] };
  const at = top ? 1 : 0;
  if (emptyProperties(blocks[at])) {
    blocks.splice(at, 1);
    for (const n of notices) if (typeof n.path === 'string') n.path = n.path.replace(/^\/blocks\/(\d+)/, (m, k) => (Number(k) > at ? `/blocks/${k - 1}` : m));
    notices.push({ code: 'notion_properties_dropped', path: `/blocks/${at}`, fix: "Notion's page properties had no values; give them values in Notion to keep them" });
  }
  return { title: typeof title === 'string' ? withoutId(title) : withoutId(stem(note)), ...rest, blocks };
}
