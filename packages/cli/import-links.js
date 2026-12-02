// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder> -o <folder>`: a link from one note to another note of the same
// import names the doc import writes for it, ./setup.md#start becoming ./setup.json#start.

import path from 'node:path';
import { addresses } from './link-list.js';

const NOTE = /\.(?:md|markdown|org)$/i;
const RENAMED = /\.(?:md|markdown|org|csv)$/i;

/** The doc `to` as a link from the doc `from`: ./setup.json, ../guide/intro.json. */
function docLink(from, to) {
  const rel = path.relative(path.dirname(path.resolve(from)), path.resolve(to)).split(path.sep).join('/');
  return rel.startsWith('../') ? rel : `./${rel}`;
}

/** The address's path part decoded as a file path, or itself when it is not valid percent-encoding. */
function decoded(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * Rewrite in place each relative address in `doc` that names a note of `notes` (paths as the import
 * lists them) from `note`'s folder: its .md, .markdown or .org ending becomes .json, any ?query and
 * #fragment kept. The out folder mirrors the notes, so the rest of the address stays as written.
 * URLs, rooted paths and links to files that are not among the notes are left. One link_to_doc
 * notice, { code, path, href, to }, per rewrite, added to `notices`. With `targetOf` (a note to the
 * doc path import writes for it, as a Notion export's renamed docs), a link to a note, a .csv one too,
 * names that doc relative to `note`'s own, decoded: Setup%200123….md becoming ./setup.json.
 */
export function relinkDoc(doc, notices, note, notes, targetOf = undefined) {
  const known = new Map(notes.map((n) => [path.resolve(n), n]));
  const from = path.dirname(path.resolve(note));
  for (const { href, path: at, sets } of addresses(doc.blocks)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/') || href.startsWith('\\')) continue;
    const [, file, rest] = href.match(/^([^?#]*)(.*)$/s);
    const linked = known.get(path.resolve(from, decoded(file)));
    if (!(targetOf ? RENAMED : NOTE).test(file) || linked === undefined) continue;
    const to = (targetOf ? docLink(targetOf(note), targetOf(linked)) : file.replace(NOTE, '.json')) + rest;
    for (const set of sets) set(to);
    notices.push({ code: 'link_to_doc', path: at, href, to });
  }
}
