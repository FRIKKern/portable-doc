// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder>` of a Notion Markdown and CSV export: every page and folder is named
// "<Page> <32 hex id>", so docs are named for the page without the id (a slug, -2 for a clash), links
// between pages point at those names, titles lose the id, and an empty property table under the
// title is dropped. Callouts (<aside>) are read by the Markdown import itself (aside-import.js).

import path from 'node:path';
import { cellText } from './csv-import.js';
import { slug } from './anchors.js';

// A Notion id at the end of a name (its _all.csv view keeps the _all).
const ID = / [0-9a-f]{32}(?=(?:_all)?$)/i;

/** The name without its Notion id. */
export const withoutId = (name) => name.replace(ID, '');

/** True when some note's name, or a folder's on its path under `folder`, ends in a Notion id. */
export const isNotion = (folder, notes) => notes.some((n) => path.relative(folder, n).split(path.sep).some((part) => ID.test(part) || ID.test(path.basename(part, path.extname(part)))));

/**
 * Each note's doc under `outFolder` as a Map, note -> doc path: each name with a Notion id as a slug
 * of it without the id, folders too, so Guide <id>.md and Guide <id>/Child <id>.md give guide.json and
 * guide/child.json; a name another doc in that folder has gets -2, -3. Names without an id stay.
 */
export function notionTargets(folder, notes, outFolder) {
  const taken = new Map(); // a doc folder -> the lowercased names in it
  const name = (part) => (ID.test(part) ? slug(withoutId(part)) || 'page' : part);
  const plan = notes.map((note) => {
    const parts = path.relative(folder, note).split(path.sep);
    const stem = path.basename(parts.at(-1), path.extname(parts.at(-1)));
    let dir = outFolder;
    for (const part of parts.slice(0, -1)) dir = path.join(dir, name(part));
    const kept = !ID.test(stem);
    const base = kept ? stem : name(stem);
    if (kept) (taken.get(dir) ?? taken.set(dir, new Set()).get(dir)).add(`${base}.json`.toLowerCase());
    return { note, dir, base, kept };
  });
  const out = new Map();
  for (const { note, dir, base, kept } of plan) {
    const names = taken.get(dir) ?? taken.set(dir, new Set()).get(dir);
    let file = `${base}.json`;
    if (!kept) {
      for (let n = 2; names.has(file.toLowerCase()); n++) file = `${base}-${n}.json`;
      names.add(file.toLowerCase());
    }
    out.set(note, path.join(dir, file));
  }
  return out;
}

// A Markdown link's address, (Setup%20<id>.md), one level of parentheses inside it.
const DEST = /\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

/**
 * `text` with each bare link to another note of the export, as Notion writes them (Setup%20<id>.md),
 * led by ./, so the Markdown import keeps it as a link (it keeps only ./, ../, / and URL addresses)
 * and relinkDoc can point it at its doc. Any other address stays as written.
 */
export function notionLinks(text, note, notes) {
  const known = new Set(notes.map((n) => path.resolve(n)));
  const from = path.dirname(path.resolve(note));
  return text.replace(DEST, (all, href) => {
    if (/^[./\\#?]/.test(href) || /^[a-z][a-z0-9+.-]*:/i.test(href)) return all;
    let file = href.replace(/[?#].*$/s, '');
    try {
      file = decodeURIComponent(file);
    } catch {
      return all;
    }
    return known.has(path.resolve(from, file)) ? `](./${href})` : all;
  });
}

const blank = (cell) => !cellText(cell).trim();

/**
 * A Notion page's { doc, notices } tidied: its title the front matter's, else its first # heading's
 * words, else `note`'s name, each without a Notion id; a two-column table right after that heading
 * whose value cells are all empty (Notion's properties with none set) dropped, with one
 * notion_properties_dropped notice. A database's .csv keeps the title its file name gives, without the id.
 */
export function notionDoc({ doc, notices, ...rest }, note) {
  const first = doc.blocks[0];
  const heading = first?.type === 'heading' && first.level === 1 ? cellText(first.content).trim() : '';
  const { title: had, ...body } = doc;
  const title = withoutId(had ?? (heading || path.basename(note, path.extname(note)))).trim();
  const props = heading ? doc.blocks[1] : undefined;
  const empty = props?.type === 'table' && (!props.head || props.head.length === 2) && props.rows.every((r) => r.length === 2 && blank(r[1]));
  const blocks = empty ? doc.blocks.filter((_, i) => i !== 1) : doc.blocks;
  const out = { ...(title ? { title } : {}), ...body, blocks };
  return { ...rest, doc: out, notices: empty ? [...notices, { code: 'notion_properties_dropped', path: '/blocks/1', fix: 'fill the properties in Notion, or write the table by hand' }] : notices };
}
