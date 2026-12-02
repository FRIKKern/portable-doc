// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folders, found by a few
// words folded as find folds them (case, accents). The folder is read once, on the first query, at most
// MAX_INDEX_DOCS .json files, each at most MAX_DOC_BYTES; after that each doc is reread only when the editor
// changes, closes or reports it (didChange, didClose, didChangeWatchedFiles), so a query never reads the folder.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { fold } from './search-index.js';
import { documentSymbols } from './lsp-symbols.js';

export const MAX_INDEX_DOCS = 5000;
export const MAX_SYMBOLS = 200;
const DELETED = 3;

const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const folded = (s) => fold(s.replace(/\s+/g, ' ').trim());

function readDoc(file) {
  try {
    return fs.statSync(file).size <= MAX_DOC_BYTES ? fs.readFileSync(file, 'utf8') : undefined;
  } catch {
    return undefined;
  }
}

/** Each heading of `text`, nested ones too, in document order: { name, key (folded), range }. */
function headings(text) {
  const out = [];
  const walk = (symbols) => {
    for (const s of symbols) {
      out.push({ name: s.name, key: folded(s.name), range: s.range });
      walk(s.children);
    }
  };
  if (Buffer.byteLength(text, 'utf8') <= MAX_DOC_BYTES) walk(documentSymbols(text));
  return out;
}

/** The index of the docs under `roots` (absolute folders); `openText(uri)` gives an open doc's text, read in place of its file. */
export function workspaceIndex(roots, openText = () => undefined) {
  let docs = null; // uri -> { root, file, text, heads }, filled on the first query
  const index = {};
  const rootOf = (file) => (file && /\.json$/i.test(file) && path.basename(file) !== 'portable-doc.json' ? roots.find((r) => under(r, file)) : undefined);
  // Keyed by the file's own URI, so an editor's spelling of it (an escaped drive colon) names the same doc.
  const put = (file, root, text) => {
    const uri = pathToFileURL(file).href;
    if (text === undefined) return void docs.delete(uri);
    if (!docs.has(uri) && docs.size >= MAX_INDEX_DOCS) return;
    docs.set(uri, { root, file, text, heads: null });
  };
  const build = () => {
    docs = new Map();
    for (const root of roots) {
      let list;
      try {
        list = jsonFiles(root, readConfig(root));
      } catch {
        continue;
      }
      for (const f of list) {
        if (docs.size >= MAX_INDEX_DOCS) return;
        const file = path.resolve(f);
        put(file, root, openText(pathToFileURL(file).href) ?? readDoc(file));
      }
    }
  };

  /** An open doc's new text; nothing before the first query, which reads it then. */
  index.update = (uri, text) => {
    const file = fileOf(uri);
    const root = rootOf(file);
    if (docs && root) put(file, root, text);
  };
  /** A doc closed in the editor: its file is read again, as the editor may not have saved it. */
  index.closed = (uri) => {
    const file = fileOf(uri);
    const root = rootOf(file);
    if (docs && root) put(file, root, readDoc(file));
  };
  /** didChangeWatchedFiles: each created or changed doc that is not open is read again, each deleted one dropped. */
  index.watched = (changes) => {
    if (!docs) return;
    for (const c of Array.isArray(changes) ? changes : []) {
      const file = fileOf(c?.uri);
      const root = rootOf(file);
      if (!root) continue;
      if (c.type === DELETED) put(file, root, undefined);
      else if (openText(c.uri) === undefined) put(file, root, readDoc(file));
    }
  };
  /** The answer to workspace/symbol: each heading whose text holds `query`, folded, at most MAX_SYMBOLS. */
  index.symbols = (query) => {
    if (!docs) build();
    const want = folded(typeof query === 'string' ? query : '');
    const out = [];
    for (const [uri, d] of docs) {
      if (d.heads === null) {
        d.heads = headings(d.text);
        d.text = null;
      }
      for (const h of d.heads) {
        if (!h.key.includes(want)) continue;
        out.push({ name: h.name, kind: 15, location: { uri, range: h.range }, containerName: path.relative(d.root, d.file).split(path.sep).join('/') });
        if (out.length >= MAX_SYMBOLS) return out;
      }
    }
    return out;
  };
  return index;
}
