// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folder whose text holds
// the query, case and accents folded as find folds them, each at its file and line. The folder is read once, on the
// first query, at most MAX_WORKSPACE_DOCS docs each at most MAX_DOC_BYTES, BATCH at a time with a yield between;
// after that one file is read again only when the editor changes it (didChange, didClose) or the disk does
// (didChangeWatchedFiles), so a query never reads the folder.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { BATCH, MAX_WORKSPACE_DOCS } from './lsp-workspace.js';
import { fold } from './search-index.js';
import { documentSymbols } from './lsp-symbols.js';

export const MAX_SYMBOLS = 200;

const tick = () => new Promise((resolve) => setImmediate(resolve));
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
const folded = (s) => fold(s).replace(/\s+/g, ' ').trim();

/** Each heading of `text`, outline order, nested ones flattened: { name, key (folded), range, container }. */
export function headingsOf(text) {
  const out = [];
  const walk = (symbols, container) => {
    for (const s of symbols) {
      out.push({ name: s.name, key: folded(s.name), range: s.range, container });
      walk(s.children, s.name);
    }
  };
  walk(documentSymbols(text), undefined);
  return out;
}

/** The heading index of the folders `roots()` names; `openText(uri)` is an open doc's live text, else undefined. */
export function headingIndex({ roots, openText }) {
  const byUri = new Map();
  let built = null;
  let reads = 0;

  const isDoc = (file) => !!file && /\.json$/i.test(file) && path.basename(file) !== CONFIG_FILE && roots().some((r) => under(r, file));
  const set = (uri, text) => (text === null ? byUri.delete(uri) : byUri.set(uri, headingsOf(text)));
  const readFile = (file) => {
    try {
      if (fs.statSync(file).size > MAX_DOC_BYTES) return null;
      reads++;
      return fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  };
  // One doc again: its live text when open, else its text on disk.
  const refresh = (uri) => set(uri, openText(uri) ?? readFile(fileOf(uri)));
  const build = async () => {
    const files = new Set();
    for (const root of roots()) {
      try {
        for (const f of jsonFiles(root, configAt(root))) files.add(path.resolve(f));
      } catch {
        // a root that cannot be walked has no docs
      }
    }
    const list = [...files].slice(0, MAX_WORKSPACE_DOCS);
    for (let i = 0; i < list.length; i += BATCH) {
      if (i) await tick();
      for (const file of list.slice(i, i + BATCH)) {
        const uri = pathToFileURL(file).href;
        if (!byUri.has(uri)) refresh(uri);
      }
    }
  };

  return {
    /** How many files were read from disk so far. */
    reads: () => reads,
    /** workspace/symbol: up to MAX_SYMBOLS headings whose folded text holds the folded query, each with its file's uri and range. */
    async query(params) {
      built ??= build();
      await built;
      const want = folded(typeof params?.query === 'string' ? params.query : '');
      const out = [];
      for (const [uri, headings] of byUri) {
        for (const h of headings) {
          if (!h.key.includes(want)) continue;
          out.push({ name: h.name, kind: 15, location: { uri, range: h.range }, ...(h.container === undefined ? {} : { containerName: h.container }) });
          if (out.length >= MAX_SYMBOLS) return out;
        }
      }
      return out;
    },
    /** An open doc's text changed in the editor (or it was opened or closed): that doc alone is read again. */
    edited(uri) {
      if (isDoc(fileOf(uri))) refresh(uri);
    },
    /** Files changed on disk: each is read again, a deleted one dropped; before the first query there is nothing to update. */
    changed(params) {
      if (!built) return;
      for (const c of params?.changes ?? []) {
        if (!isDoc(fileOf(c?.uri))) continue;
        if (c.type === 3 && openText(c.uri) === undefined) byUri.delete(c.uri);
        else refresh(c.uri);
      }
    },
  };
}
