// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folder whose text holds the
// query, case and accents folded as find folds them (search-index.js), each with its file and line, at most
// MAX_SYMBOLS. The folder is read once, on the first query: at most MAX_WORKSPACE_DOCS docs, each at most
// MAX_DOC_BYTES, portable-doc.json's exclude globs leaving docs out. After that only a changed doc is read again:
// an open doc from the editor's text, a file changed on disk from its watch event; a changed portable-doc.json
// drops the index, as its excludes may have moved.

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

const STRING = 15;
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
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
// Each heading of a doc's text, nested ones too, flattened: { name, key (folded), range }.
const headings = (text, out = []) => {
  const walk = (symbols) => {
    for (const s of symbols) out.push({ name: s.name, key: fold(s.name), range: s.selectionRange }), walk(s.children);
  };
  walk(documentSymbols(text));
  return out;
};

/** The folder's heading index. `textOf(uri)` is an open doc's live text (undefined when closed); `message(text)` tells the editor. */
export function folderSymbols({ textOf, message }) {
  let roots = [];
  let index = null; // uri -> { file, heads }
  const rootOf = (file) => roots.find((r) => under(r, file));
  const inWorkspace = (file) => {
    if (!file || !/\.json$/i.test(file) || path.basename(file) === CONFIG_FILE) return false;
    const root = rootOf(file);
    try {
      return Boolean(root) && !excluder(configAt(root))(file);
    } catch {
      return false;
    }
  };
  const read = (file) => {
    const uri = pathToFileURL(file).href;
    let text = textOf(uri);
    if (text === undefined) {
      try {
        if (fs.statSync(file).size > MAX_DOC_BYTES) return index.delete(uri);
        text = fs.readFileSync(file, 'utf8');
      } catch {
        return index.delete(uri);
      }
    }
    index.set(uri, { file, heads: Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES ? [] : headings(text) });
  };
  const build = () => {
    index = new Map();
    const files = new Set();
    for (const root of roots) {
      try {
        for (const f of jsonFiles(root, configAt(root))) files.add(path.resolve(f));
      } catch {
        // a root that cannot be walked has no docs
      }
    }
    if (files.size > MAX_WORKSPACE_DOCS) message(`${files.size} .json files under the workspace, more than ${MAX_WORKSPACE_DOCS}; workspace symbols list the headings of the first ${MAX_WORKSPACE_DOCS}`);
    for (const file of [...files].sort().slice(0, MAX_WORKSPACE_DOCS)) read(file);
  };
  // One doc read again, if the index holds it or has room for it.
  const refresh = (file) => {
    if (!index || !inWorkspace(file)) return;
    if (index.has(pathToFileURL(file).href) || index.size < MAX_WORKSPACE_DOCS) read(file);
  };

  return {
    start(folders) {
      roots = folders.map((f) => path.resolve(f));
      index = null;
    },
    /** workspace/symbol: each heading whose folded text holds the folded query, by file then place. */
    query(text) {
      if (!index) build();
      const want = fold(String(text ?? '').trim());
      const out = [];
      for (const [uri, { file, heads }] of [...index].sort((a, b) => (a[1].file < b[1].file ? -1 : 1))) {
        const container = path.relative(rootOf(file) ?? path.dirname(file), file).split(path.sep).join('/');
        for (const h of heads) {
          if (!h.key.includes(want)) continue;
          out.push({ name: h.name, kind: STRING, location: { uri, range: h.range }, containerName: container });
          if (out.length === MAX_SYMBOLS) return out;
        }
      }
      return out;
    },
    /** An open doc's text changed, or it closed (read from disk again). */
    changed: (uri) => refresh(fileOf(uri)),
    /** workspace/didChangeWatchedFiles: each changed file read again, a deleted one dropped; a portable-doc.json drops the index. */
    watched(params) {
      if (!index) return;
      for (const c of params?.changes ?? []) {
        const file = fileOf(c?.uri);
        if (!file) continue;
        if (path.basename(file) === CONFIG_FILE) return void (index = null);
        if (c.type === 3) index.delete(pathToFileURL(file).href);
        else if (textOf(pathToFileURL(file).href) === undefined) refresh(file);
      }
    },
  };
}
