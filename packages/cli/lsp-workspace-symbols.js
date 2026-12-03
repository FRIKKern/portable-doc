// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folder whose text
// holds the query, case and accents folded as MCP find folds them, each with its file and line. The folder is
// read once, on the first query: at most MAX_SYMBOL_DOCS docs (portable-doc.json's exclude globs applied), each
// at most MAX_DOC_BYTES. After that a doc is read again only when it changes (didChange, or a file watcher
// event), so a query never reads the folder. An open doc's headings are its live text's. At most MAX_SYMBOLS answers.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { documentSymbols } from './lsp-symbols.js';
import { fold } from './search-index.js';

export const MAX_SYMBOL_DOCS = 5000;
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

// A doc's headings, flat and in order: { name, folded, range }.
function headingsOf(text) {
  const out = [];
  const walk = (symbols) => {
    for (const s of symbols) {
      out.push({ name: s.name, folded: fold(s.name), range: s.selectionRange });
      walk(s.children);
    }
  };
  walk(documentSymbols(text));
  return out;
}

/** The heading index of the workspace folders `roots()`; `openText(uri)` is the editor's text of an open doc, else undefined. */
export function workspaceSymbols(roots, openText) {
  let index = null; // uri → headings, built on the first query
  const docRoot = (file) => {
    if (!file || !/\.json$/i.test(file) || path.basename(file) === CONFIG_FILE) return null;
    const root = roots().find((r) => under(r, file));
    if (!root) return null;
    try {
      return excluder(configAt(root))(file) ? null : root;
    } catch {
      return root;
    }
  };
  const read = (uri, file) => {
    const live = openText(uri);
    if (live !== undefined) return Buffer.byteLength(live, 'utf8') > MAX_DOC_BYTES ? [] : headingsOf(live);
    try {
      return fs.statSync(file).size > MAX_DOC_BYTES ? [] : headingsOf(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  };
  const build = () => {
    index = new Map();
    const files = new Set();
    for (const root of roots()) {
      try {
        for (const f of jsonFiles(root, configAt(root))) files.add(path.resolve(f));
      } catch {
        // a root that cannot be walked has no docs
      }
    }
    for (const file of [...files].sort().slice(0, MAX_SYMBOL_DOCS)) {
      const uri = pathToFileURL(file).href;
      const headings = read(uri, file);
      if (headings) index.set(uri, headings);
    }
  };
  // One doc read again; a doc new to an index already full stays out.
  const refresh = (uri) => {
    if (!index) return;
    const file = fileOf(uri);
    const headings = docRoot(file) ? read(uri, file) : null;
    if (!headings) index.delete(uri);
    else if (index.has(uri) || index.size < MAX_SYMBOL_DOCS) index.set(uri, headings);
  };
  return {
    /** A doc opened, edited or closed in the editor: its headings read again (from disk once closed). */
    refresh,
    /** workspace/didChangeWatchedFiles: each changed doc read again, a deleted one dropped. */
    changed(params) {
      for (const c of params?.changes ?? []) {
        if (c?.type !== 3) refresh(c?.uri);
        // A deleted doc, or a deleted folder's docs, dropped.
        else if (typeof c.uri === 'string') for (const uri of [...(index?.keys() ?? [])]) if (uri === c.uri || uri.startsWith(`${c.uri}/`)) index.delete(uri);
      }
    },
    /** workspace/symbol: the headings whose folded text holds the folded query, in file order, at most MAX_SYMBOLS. */
    query(text) {
      if (!index) build();
      const want = fold(String(text ?? '').trim());
      const out = [];
      for (const [uri, headings] of index) {
        const file = fileOf(uri);
        const root = roots().find((r) => under(r, file));
        const container = root ? path.relative(root, file) : path.basename(file);
        for (const h of headings) {
          if (!h.folded.includes(want)) continue;
          out.push({ name: h.name, kind: 15, location: { uri, range: h.range }, containerName: container });
          if (out.length >= MAX_SYMBOLS) return out;
        }
      }
      return out;
    },
  };
}
