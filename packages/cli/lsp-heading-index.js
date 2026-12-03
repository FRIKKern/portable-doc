// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folder, found by a few
// letters with case and accents folded as search folds them. The index is built once, at the first query, from at most
// MAX_WORKSPACE_DOCS docs each at most MAX_DOC_BYTES (an open doc from its live text), then kept by file: an edited
// doc from its new text, a file changed on disk from that file alone, so a query never reads the folder again.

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

const folded = (s) => fold(s.replace(/\s+/g, ' ').trim());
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
const readDoc = (file) => {
  try {
    return fs.statSync(file).size <= MAX_DOC_BYTES ? fs.readFileSync(file, 'utf8') : null;
  } catch {
    return null;
  }
};
// Each heading of a doc's text, nested ones flattened in document order.
function headingsOf(text) {
  const out = [];
  const walk = (list) => {
    for (const s of list) {
      out.push({ name: s.name, folded: folded(s.name), range: s.range });
      walk(s.children);
    }
  };
  walk(text === null ? [] : documentSymbols(text));
  return out;
}

/** The heading index. `live(uri)` is an open doc's text, else undefined; `reads()` counts the files read from disk. */
export function headingIndex(live) {
  let roots = [];
  let index = null;
  let reads = 0;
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
    reads++;
    return readDoc(file);
  };
  const keep = (uri, text) => {
    const list = headingsOf(text);
    if (list.length) index.set(uri, list);
    else index.delete(uri);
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
    for (const file of [...files].slice(0, MAX_WORKSPACE_DOCS)) {
      const uri = pathToFileURL(file).href;
      keep(uri, live(uri) ?? fromDisk(file));
    }
  };
  return {
    start(folders) {
      roots = folders;
    },
    /** An open doc's new text: its headings, and no other file's, are taken again. */
    edited(uri, text) {
      if (index && inWorkspace(fileOf(uri))) keep(uri, text);
    },
    /** A doc closed in the editor: its headings from disk again. */
    closed(uri) {
      const file = fileOf(uri);
      if (index && inWorkspace(file)) keep(uri, fromDisk(file));
    },
    /** workspace/didChangeWatchedFiles: each changed file read again, a deleted one dropped; an open doc keeps its live text. */
    changed(params) {
      if (!index) return;
      for (const c of params?.changes ?? []) {
        const file = fileOf(c?.uri);
        if (!inWorkspace(file)) continue;
        const uri = pathToFileURL(file).href;
        if (live(uri) !== undefined) continue;
        keep(uri, c.type === 3 ? null : fromDisk(file));
      }
    },
    /** workspace/symbol: each heading holding `query`, folded, with its doc and range; at most MAX_SYMBOLS. */
    symbols(query) {
      if (!index) build();
      const wanted = folded(typeof query === 'string' ? query : '');
      const out = [];
      for (const [uri, list] of index) {
        const root = roots.find((r) => under(r, fileOf(uri)));
        for (const h of list) {
          if (!h.folded.includes(wanted)) continue;
          out.push({ name: h.name, kind: STRING, location: { uri, range: h.range }, containerName: root ? path.relative(root, fileOf(uri)).split(path.sep).join('/') : '' });
          if (out.length >= MAX_SYMBOLS) return out;
        }
      }
      return out;
    },
    reads: () => reads,
  };
}
