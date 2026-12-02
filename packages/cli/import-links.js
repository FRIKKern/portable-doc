// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder> -o <folder>`: a link from one note to another note of the same
// import names the doc import writes for it, ./setup.md#start becoming ./setup.json#start.

import path from 'node:path';
import { addresses } from './link-list.js';

const NOTE = /\.(?:md|markdown)$/i;

/** The address's path part decoded as a file path, or itself when it is not valid percent-encoding. */
function decoded(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

// The doc `place` gives the note at `target` (resolved), as a relative address from `note`'s doc.
function placed(place, note, target) {
  const doc = [...place].find(([n]) => path.resolve(n) === target)?.[1];
  const rel = path.relative(path.dirname(place.get(note)), doc).split(path.sep).join('/');
  return rel.startsWith('../') ? rel : `./${rel}`;
}

/**
 * Rewrite in place each relative address in `doc` that names a note of `notes` (paths as the import
 * lists them) from `note`'s folder: its .md or .markdown ending becomes .json, any ?query and
 * #fragment kept. The out folder mirrors the notes, so the rest of the address stays as written.
 * URLs, rooted paths and links to files that are not among the notes are left. One link_to_doc
 * notice, { code, path, href, to }, per rewrite, added to `notices`. With `place` (a note to the doc
 * import writes for it, its name changed as a Notion export's are), the address is that doc's path
 * from this note's doc, ./ first, decoded: Setup%200123….md becoming ./setup.json.
 */
export function relinkDoc(doc, notices, note, notes, place = undefined) {
  const known = new Set(notes.map((n) => path.resolve(n)));
  const from = path.dirname(path.resolve(note));
  for (const { href, path: at, sets } of addresses(doc.blocks)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/') || href.startsWith('\\')) continue;
    const [, file, rest] = href.match(/^([^?#]*)(.*)$/s);
    if (!NOTE.test(file) || !known.has(path.resolve(from, decoded(file)))) continue;
    const to = (place ? placed(place, note, path.resolve(from, decoded(file))) : file.replace(NOTE, '.json')) + rest;
    for (const set of sets) set(to);
    notices.push({ code: 'link_to_doc', path: at, href, to });
  }
}
