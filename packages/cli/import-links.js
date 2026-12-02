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

// The doc `byPath` gives the note at `linked`, as a path from the doc of `note`: / between parts, ./ first.
function docPath(byPath, note, linked) {
  const rel = path.relative(path.dirname(byPath.get(path.resolve(note))), byPath.get(linked)).split(path.sep).join('/');
  return rel.startsWith('../') ? rel : `./${rel}`;
}

/**
 * Rewrite in place each relative address in `doc` that names a note of `notes` (paths as the import
 * lists them) from `note`'s folder: its .md or .markdown ending becomes .json, any ?query and
 * #fragment kept. The out folder mirrors the notes, so the rest of the address stays as written.
 * URLs, rooted paths and links to files that are not among the notes are left. One link_to_doc
 * notice, { code, path, href, to }, per rewrite, added to `notices`. With `targets` (a Map of each
 * note to its doc, when the docs are named otherwise, as a Notion export's), the address is the
 * linked doc's path from this doc's folder, decoded, ./ first.
 */
export function relinkDoc(doc, notices, note, notes, targets = undefined) {
  const known = new Set(notes.map((n) => path.resolve(n)));
  const from = path.dirname(path.resolve(note));
  const byPath = targets && new Map([...targets].map(([n, out]) => [path.resolve(n), out]));
  for (const { href, path: at, sets } of addresses(doc.blocks)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/') || href.startsWith('\\')) continue;
    const [, file, rest] = href.match(/^([^?#]*)(.*)$/s);
    const linked = path.resolve(from, decoded(file));
    if (!NOTE.test(file) || !known.has(linked)) continue;
    const to = (byPath ? docPath(byPath, note, linked) : file.replace(NOTE, '.json')) + rest;
    for (const set of sets) set(to);
    notices.push({ code: 'link_to_doc', path: at, href, to });
  }
}
