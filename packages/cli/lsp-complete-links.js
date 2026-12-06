// SPDX-License-Identifier: Apache-2.0
// Completion of link addresses for `portable-doc lsp`, in an "href" value (link marks, link nodes, actions, cards, toc items):
// after #, the open doc's heading anchors (anchor-key.js, as the dead-link check reads them) with their text, then its block ids;
// after ./, ../ or a bare name, the relative path of each .json doc under the workspace folder from the open doc's folder;
// after file.json#, that doc's anchors read from disk. The folder listing reads at most MAX_LISTED_DOCS names and is kept
// until forget() (each change); another doc is read only when its anchors are asked for and it is at most MAX_DOC_BYTES.

import path from 'node:path';
import { anchorKeys } from './anchor-key.js';
import { eachBlock, outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { listInside, readInside, under } from './inside-folder.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { scan } from './lsp-complete.js';
import { lineStarts, offsetAt, parseText, positionAt } from './lsp-text.js';
import { isRenderable } from './shared.js';

export const MAX_LISTED_DOCS = 5000;
const FILE = 17;
const REFERENCE = 18;

/** Each #anchor of `doc` with its detail: heading anchors with the heading's text, then block ids not already named. */
function anchorList(doc) {
  if (!isRenderable(doc)) return [];
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const heads = outline(blocks);
  const out = anchorKeys(blocks).map((key, i) => [key, heads[i].text || `h${heads[i].level}`]);
  const seen = new Set(out.map(([key]) => key));
  eachBlock(blocks, (b) => {
    const key = typeof b?.id === 'string' && b.id.trim() !== '' ? `#${b.id}` : null;
    if (key && !seen.has(key)) seen.add(key), out.push([key, `${typeof b.type === 'string' ? b.type : 'block'} id`]);
  });
  return out;
}

/** The .json docs under `root`, sorted, at most MAX_LISTED_DOCS names read; dot folders, node_modules, portable-doc.json and excluded files left out. */
function listDocs(root) {
  let excluded = () => false;
  try {
    excluded = excluder(readConfig(root));
  } catch {
    // a bad portable-doc.json excludes nothing
  }
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = listInside(root, dir);
    } catch {
      return;
    }
    for (const e of entries) {
      if (found.length >= MAX_LISTED_DOCS) return;
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
      } else if (/\.json$/i.test(e.name) && e.name !== CONFIG_FILE) {
        let out = false;
        try {
          out = excluded(at);
        } catch {
          out = false;
        }
        if (!out) found.push(at);
      }
    }
  };
  walk(root);
  return found.sort();
}

/** A completer: complete(text, position, file) gives the address list in an href value, else null; forget() drops the folder listing. */
export function linkCompleter(roots = () => []) {
  let listed = null;
  const docs = (file) => {
    if (!listed) {
      const all = new Set();
      const folders = roots().length ? roots() : [path.dirname(file)];
      for (const root of folders) for (const f of listDocs(root)) if (all.size < MAX_LISTED_DOCS) all.add(path.resolve(f));
      listed = [...all];
    }
    return listed;
  };
  // A path from `from` to `to` as a link writes it: / separators, ./ first when `dotted` and it does not climb.
  const relative = (from, to, dotted) => {
    const rel = path.relative(from, to).split(path.sep).join('/');
    return rel.startsWith('../') || !dotted ? rel : `./${rel}`;
  };
  // Another doc's anchors, read from disk when it is small enough and inside `root` by real path; none for one
  // missing, too big, outside or not a doc.
  const anchorsOn = (root, file) => {
    try {
      return anchorList(parseText(readInside(root, file, { encoding: 'utf8', max: MAX_DOC_BYTES }))?.doc);
    } catch {
      return [];
    }
  };

  return {
    forget() {
      listed = null;
    },
    complete(text, position, file) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const { open, string } = scan(text, offset);
      if (string === null || !open.length || text[open.at(-1)] !== '{') return null;
      if (!/"href"\s*:\s*$/.test(text.slice(Math.max(0, string - 200), string))) return null;
      const typed = text.slice(string + 1, offset);
      const range = { start: positionAt(starts, string + 1), end: positionAt(starts, offset) };
      const list = (pairs, kind) => ({
        isIncomplete: false,
        items: pairs
          .filter(([label]) => label.startsWith(typed))
          .map(([label, detail], i) => ({ label, kind, detail, sortText: String(i).padStart(4, '0'), filterText: label, textEdit: { range, newText: label } })),
      });
      if (typed.startsWith('#')) return list(anchorList(parseText(text)?.doc), REFERENCE);
      if (!file || typed === '' || /^[a-z][a-z0-9+.-]*:/i.test(typed) || typed.startsWith('/')) return null;
      const here = path.dirname(file);
      const hash = typed.indexOf('#');
      if (hash >= 0) {
        const address = typed.slice(0, hash);
        if (!/\.json$/i.test(address)) return null;
        // Only a doc inside a workspace folder (the one it lies in, else the open doc's), else the open doc's own folder.
        const at = path.resolve(here, address);
        const root = roots().find((r) => under(r, at)) ?? roots().find((r) => under(r, path.resolve(file))) ?? here;
        return list(anchorsOn(root, at).map(([key, detail]) => [`${address}${key}`, detail]), REFERENCE);
      }
      const dotted = typed.startsWith('./') || typed === '.';
      const self = path.resolve(file);
      return list(docs(file).filter((f) => f !== self).map((f) => [relative(here, f, dotted), 'doc']), FILE);
    },
  };
}
