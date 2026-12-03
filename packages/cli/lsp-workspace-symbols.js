// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folder whose
// text holds the query, folded as find folds words (case and accents), each with its file and line.
// The folder is read once, on the first query: at most MAX_WORKSPACE_DOCS docs, each at most
// MAX_DOC_BYTES, portable-doc.json's exclude globs applied. After that a doc is read again only when
// the editor changes it (its live text) or reports it changed on disk, so a query never rereads the folder.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { documentSymbols } from './lsp-symbols.js';
import { MAX_WORKSPACE_DOCS } from './lsp-workspace.js';
import { fold } from './search-index.js';

export const MAX_SYMBOLS = 200;

const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};
const configAt = (root) => {
  try {
    return readConfig(root);
  } catch {
    return null;
  }
};
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Each heading of `text`, flattened from the outline: { name, folded, range }. */
function headings(text) {
  const out = [];
  const walk = (list) => {
    for (const s of list) {
      out.push({ name: s.name, folded: fold(s.name), range: s.range });
      walk(s.children);
    }
  };
  walk(documentSymbols(text));
  return out;
}

/** The heading index of the workspace folders given to `start`, built on the first query. */
export function workspaceSymbols() {
  let roots = [];
  let index = null; // file -> headings
  const inWorkspace = (file) => {
    if (!file || !/\.json$/i.test(file) || path.basename(file) === CONFIG_FILE) return false;
    const root = roots.find((r) => under(r, file));
    if (!root) return false;
    try {
      return !excluder(configAt(root))(file);
    } catch {
      return true;
    }
  };
  const fromDisk = (file) => {
    try {
      if (fs.statSync(file).size > MAX_DOC_BYTES) return [];
      return headings(fs.readFileSync(file, 'utf8'));
    } catch {
      return null; // gone
    }
  };
  const build = () => {
    index = new Map();
    for (const root of roots) {
      let files = [];
      try {
        files = jsonFiles(root, configAt(root));
      } catch {
        // a root that cannot be walked has no docs
      }
      for (const f of files) {
        if (index.size >= MAX_WORKSPACE_DOCS) return;
        const file = path.resolve(f);
        if (index.has(file)) continue;
        const list = fromDisk(file);
        if (list) index.set(file, list);
      }
    }
  };
  const put = (file, list) => {
    if (list === null) index.delete(file);
    else if (index.has(file) || index.size < MAX_WORKSPACE_DOCS) index.set(file, list);
  };
  return {
    start(folders) {
      roots = folders;
    },
    /** An open doc's live text; before the first query there is no index to update. */
    edited(uri, text) {
      const file = fileOf(uri);
      if (index && inWorkspace(file)) put(file, Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES ? [] : headings(text));
    },
    /** A doc closed, or files changed on disk (workspace/didChangeWatchedFiles), each read again unless `isOpen`. */
    changed(uris, isOpen) {
      if (!index) return;
      for (const uri of uris) {
        const file = fileOf(uri);
        if (inWorkspace(file) && !isOpen(pathToFileURL(file).href)) put(file, fromDisk(file));
      }
    },
    /** workspace/symbol: the headings holding `query`, folded, in file and line order, at most MAX_SYMBOLS. */
    query(query) {
      if (!index) build();
      const wanted = fold(String(query ?? '').replace(/\s+/g, ' ').trim());
      const out = [];
      for (const file of [...index.keys()].sort()) {
        const root = roots.find((r) => under(r, file));
        for (const h of index.get(file)) {
          if (!h.folded.includes(wanted)) continue;
          out.push({ name: h.name, kind: 15, location: { uri: pathToFileURL(file).href, range: h.range }, containerName: root ? path.relative(root, file).split(path.sep).join('/') : path.basename(file) });
          if (out.length >= MAX_SYMBOLS) return out;
        }
      }
      return out;
    },
  };
}
