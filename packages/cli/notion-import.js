// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder>` of a Notion Markdown and CSV export: every page and folder name
// ends in Notion's 32-character hex id (Setup 0123….md, Setup 0123…/). The docs are named without
// it, as a slug (setup.json, setup/), clash-safe as split names its parts (setup-2.json), and the
// page's title loses it too. Names without an id are kept as import writes them.

import path from 'node:path';
import { slug } from './anchors.js';

const ID = /\s+[0-9a-f]{32}$/i;
const NOTE = /\.(?:md|markdown|ipynb|html?)$/i;

const stem = (part) => part.replace(NOTE, '');

/** Whether any note under `folder` (or a folder it is in) is named as Notion names its pages. */
export const isNotionExport = (folder, notes) => notes.some((n) => path.relative(folder, n).split(path.sep).some((part) => ID.test(stem(part))));

/** A Notion page's title from its file name: the id left out. */
export const notionTitle = (note) => stem(path.basename(note)).replace(ID, '').trim();

/**
 * Each note of `notes` (under `folder`) to its doc's path relative to the -o folder: each name with
 * a Notion id a slug of the rest (`page` when none is left), with -2, -3 where a sibling has the name
 * already; a name without an id kept, its note's ending .json. Siblings in the input stay siblings.
 */
export function notionNames(folder, notes) {
  const parts = notes.map((n) => path.relative(folder, n).split(path.sep));
  const taken = new Map(); // an input folder to the output names in it, lowercased
  const names = (parent) => taken.get(parent) ?? taken.set(parent, new Set()).get(parent);
  const own = (p, k) => (k === p.length - 1 ? `${stem(p[k])}.json` : p[k]);
  for (const p of parts) p.forEach((part, k) => ID.test(stem(part)) || names(p.slice(0, k).join('/')).add(own(p, k).toLowerCase()));
  const named = new Map(); // an input path to its output name
  return new Map(notes.map((note, i) => {
    const p = parts[i];
    const out = p.map((part, k) => {
      const key = p.slice(0, k + 1).join('/');
      if (named.has(key)) return named.get(key);
      const last = k === p.length - 1;
      let name = own(p, k);
      if (ID.test(stem(part))) {
        const base = slug(stem(part).replace(ID, '')) || 'page';
        const used = names(p.slice(0, k).join('/'));
        for (let n = 1; ; n++) {
          name = `${n === 1 ? base : `${base}-${n}`}${last ? '.json' : ''}`;
          if (!used.has(name)) break;
        }
        used.add(name);
      }
      named.set(key, name);
      return name;
    });
    return [note, path.join(...out)];
  }));
}

// A cell with no words.
const blankCell = (cell) => cell.every((n) => n.type === 'text' && !n.value.trim());

/**
 * A Notion page's doc: its title the page's name without the id (a front matter title loses the id
 * too), and a table of properties with no values (every cell past the first blank) right after the
 * title heading dropped, with one notion_properties_dropped notice. Returns the new doc.
 */
export function notionDoc(doc, notices, note) {
  const at = doc.blocks[0]?.type === 'heading' && doc.blocks[0].level === 1 ? 1 : 0;
  const props = doc.blocks[at];
  if (props?.type === 'table' && props.rows.every((r) => r.slice(1).every(blankCell))) {
    doc.blocks.splice(at, 1);
    notices.push({ code: 'notion_properties_dropped', path: `/blocks/${at}`, fix: 'Notion wrote a table of empty properties after the title; it is left out' });
  }
  const { title, ...rest } = doc;
  return { title: typeof title === 'string' ? title.replace(ID, '') : notionTitle(note), ...rest };
}
