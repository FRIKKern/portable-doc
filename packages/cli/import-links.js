// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder> -o <folder>`: a link from one note to another note of the same
// import names the doc import writes for it, ./setup.md#start becoming ./setup.json#start.

import path from 'node:path';
import { addresses } from './link-list.js';

const NOTE = /\.(?:md|markdown|org)$/i;

/** The address's path part decoded as a file path, or itself when it is not valid percent-encoding. */
function decoded(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

// The path from `from`'s folder to `to`, with / and led by ./ or ../.
function docPath(from, to) {
  const rel = path.relative(path.dirname(from), to).split(path.sep).join('/');
  return rel.startsWith('../') ? rel : `./${rel}`;
}

/**
 * Rewrite in place each relative address in `doc` that names a note of `notes` (paths as the import
 * lists them) from `note`'s folder: its .md, .markdown or .org ending becomes .json, any ?query and
 * #fragment kept. The out folder mirrors the notes, so the rest of the address stays as written.
 * URLs, rooted paths and links to files that are not among the notes are left. One link_to_doc
 * notice, { code, path, href, to }, per rewrite, added to `notices`. Given `target` (a note to its doc's
 * path, as a Notion export renames them), a link to any note of `notes` is its doc's path from `note`'s
 * doc, decoded and led by ./ or ../, as ./setup.json for Setup%20<id>.md.
 */
export function relinkDoc(doc, notices, note, notes, target = undefined) {
  const known = new Map(notes.map((n) => [path.resolve(n), n]));
  const from = path.dirname(path.resolve(note));
  for (const { href, path: at, sets } of addresses(doc.blocks)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/') || href.startsWith('\\')) continue;
    const [, file, rest] = href.match(/^([^?#]*)(.*)$/s);
    const linked = known.get(path.resolve(from, decoded(file)));
    if (!linked || (!target && !NOTE.test(file))) continue;
    const to = (target ? docPath(target(note), target(linked)) : file.replace(NOTE, '.json')) + rest;
    for (const set of sets) set(to);
    notices.push({ code: 'link_to_doc', path: at, href, to });
  }
}
