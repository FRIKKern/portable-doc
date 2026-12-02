// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder>` of a Notion Markdown and CSV export: every page and folder name
// ends in a 32-digit hex id (Setup 0123….md, Setup 0123…/), so the docs are named without it, as
// split names parts (setup.json, -2 for a clash), a page's # title line is the doc's title, and the
// empty property table Notion writes under it is left out, with a notice.

import path from 'node:path';
import { slug } from './anchors.js';

const ID = / [0-9a-f]{32}(?=(?:_all)?$)/i;
const stem = (file) => path.basename(file, path.extname(file));

/** A name without Notion's id: "Setup 0123…" as "Setup". */
export const withoutId = (name) => name.replace(ID, '');

/** Whether `files` look like a Notion export: some file's name ends in Notion's id. */
export const isNotionExport = (files) => files.some((f) => ID.test(stem(f)));

/**
 * Each of `files` (under `folder`, in order) to its doc under `outFolder`: each folder and file name
 * without its id, as a slug (`page` for none), -2, -3 for a clash in one folder. A Map, file to doc.
 */
export function notionTargets(folder, files, outFolder) {
  const taken = new Map(); // an out folder to the names given in it
  const claim = (dir, base, ext) => {
    if (!taken.has(dir)) taken.set(dir, new Set());
    const used = taken.get(dir);
    let name = `${base}${ext}`;
    for (let n = 2; used.has(name); n++) name = `${base}-${n}${ext}`;
    used.add(name);
    return name;
  };
  const nameOf = (part) => slug(withoutId(part)) || 'page';
  const dirs = new Map([['.', '']]);
  const dirOf = (rel) => {
    if (!dirs.has(rel)) {
      const parent = dirOf(path.dirname(rel));
      dirs.set(rel, path.join(parent, claim(parent, nameOf(path.basename(rel)), '/')).replace(/[\\/]$/, ''));
    }
    return dirs.get(rel);
  };
  const out = new Map();
  for (const file of files) {
    const rel = path.relative(folder, file);
    const dir = dirOf(path.dirname(rel));
    out.set(file, path.join(outFolder, dir, claim(dir, nameOf(stem(rel)), '.json')));
  }
  return out;
}

/** The address from the doc `from` to the doc `to`: ./setup.json, ../guide.json. */
export function docHref(from, to) {
  const rel = path.relative(path.dirname(from), to).split(path.sep).join('/');
  return rel.startsWith('../') ? rel : `./${rel}`;
}

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const DELIMITER = /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * A Notion page's Markdown as { text, title, notices }: its first line, # Title, is the title (without
 * an id), else `file`'s name without its id; that line, and an empty property table right under it,
 * are blanked so every other line keeps its number. The table left out is one notice.
 */
export function notionPage(markdown, file) {
  const lines = markdown.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const head = /^#[ \t]+(.*?)[ \t#]*$/.exec(lines[i] ?? '');
  if (!head) return { text: markdown, title: withoutId(stem(file)), notices: [] };
  lines[i] = '';
  let j = i + 1;
  while (j < lines.length && !lines[j].trim()) j++;
  let k = j;
  while (k < lines.length && lines[k].trim().startsWith('|')) k++;
  const notices = [];
  if (k > j && lines.slice(j, k).every((l) => DELIMITER.test(l.trim()) || cells(l).every((c) => c === ''))) {
    for (let n = j; n < k; n++) lines[n] = '';
    notices.push({ code: 'notion_properties_dropped', path: '/blocks', line: j + 1, lines: k - j, fix: "Notion's empty property table under the title is left out" });
  }
  return { text: lines.join('\n'), title: withoutId(head[1].trim()) || withoutId(stem(file)), notices };
}
