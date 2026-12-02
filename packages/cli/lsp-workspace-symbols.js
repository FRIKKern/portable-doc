// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folder whose text holds
// the query, case and accents folded, each at its file and line. The index is built once, on the first query, from
// at most MAX_WORKSPACE_DOCS docs of at most MAX_DOC_BYTES each, BATCH at a time; after that a doc is read again only
// when it changes (live text from the editor, or a file changed on disk), so a query never rereads the folder.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { documentSymbols } from './lsp-symbols.js';
import { BATCH, MAX_WORKSPACE_DOCS } from './lsp-workspace.js';

export const MAX_SYMBOLS = 200;
const STRING = 15;

const tick = () => new Promise((resolve) => setImmediate(resolve));
/** Text as a query matches it: accents dropped, lower case, spaces collapsed. */
export const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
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
// Each heading of a doc's text, outline order, flat: { name, folded, range }.
const headingsOf = (text) => {
  const out = [];
  const walk = (list) => list.forEach((s) => (out.push({ name: s.name, folded: fold(s.name), range: s.selectionRange }), walk(s.children)));
  walk(documentSymbols(text));
  return out;
};

/** The index; `liveText(uri)` is the editor's text of an open doc, undefined for one not open. */
export function workspaceSymbols(liveText) {
  let roots = [];
  let index = new Map(); // uri -> headings
  let ready = false;
  let building = null;
  const pending = new Set();

  const rootOf = (file) =>
    roots.find((r) => {
      const rel = path.relative(r, file);
      return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
    });
  const inWorkspace = (file) => {
    if (!file || !/\.json$/i.test(file) || path.basename(file) === CONFIG_FILE) return false;
    const root = rootOf(file);
    try {
      return Boolean(root) && !excluder(configAt(root))(file);
    } catch {
      return Boolean(root);
    }
  };
  // A doc's headings from the editor's text when open, else from disk; none for a file too big or gone.
  const read = (file) => {
    const uri = pathToFileURL(file).href;
    const live = liveText(uri);
    if (live !== undefined) return headingsOf(live);
    try {
      return fs.statSync(file).size <= MAX_DOC_BYTES ? headingsOf(fs.readFileSync(file, 'utf8')) : [];
    } catch {
      return null;
    }
  };
  const set = (file) => {
    const uri = pathToFileURL(file).href;
    const headings = read(file);
    if (headings === null) index.delete(uri);
    else index.set(uri, headings);
  };
  const build = async () => {
    await tick();
    const files = new Set();
    for (const root of roots) {
      try {
        for (const f of jsonFiles(root, configAt(root))) files.add(path.resolve(f));
      } catch {
        // a root that cannot be walked has no docs
      }
    }
    const list = [...files].slice(0, MAX_WORKSPACE_DOCS);
    index = new Map();
    for (let i = 0; i < list.length; i += BATCH) {
      if (i) await tick();
      for (const file of list.slice(i, i + BATCH)) set(file);
    }
    // Docs edited while the folder was read: read again, in case their batch came before the edit.
    for (const file of pending) set(file);
    pending.clear();
    ready = true;
  };
  const whenReady = () => (ready ? Promise.resolve() : (building ??= build().finally(() => (building = null))));
  // An update to one file: applied now when the index is built, else held for the build to read again.
  const update = (file) => {
    if (!inWorkspace(file)) return;
    if (ready) set(file);
    else if (building) pending.add(file);
  };

  return {
    start(folders) {
      roots = folders;
    },
    /** workspace/symbol: the headings whose folded text holds the folded query, at most MAX_SYMBOLS. */
    async query(params) {
      await whenReady();
      const wanted = fold(params?.query ?? '');
      const out = [];
      for (const [uri, headings] of index) {
        for (const h of headings) {
          if (!h.folded.includes(wanted)) continue;
          out.push({ name: h.name, kind: STRING, location: { uri, range: h.range }, containerName: path.basename(fileOf(uri) ?? uri) });
          if (out.length >= MAX_SYMBOLS) return out;
        }
      }
      return out;
    },
    /** A doc opened, edited or closed in the editor: its headings from its live text, or from disk once closed. */
    edited(uri) {
      update(fileOf(uri));
    },
    /** Files changed on disk: each read again, or dropped when deleted; a changed portable-doc.json builds the index again. */
    changed(params) {
      for (const c of params?.changes ?? []) {
        const file = fileOf(c?.uri);
        if (!file) continue;
        if (path.basename(file) === CONFIG_FILE) {
          ready = false; // the next query reads the folder again, as excludes may have changed
          return;
        }
        if (c.type === 3) {
          index.delete(pathToFileURL(file).href);
          pending.delete(file);
        } else update(file);
      }
    },
  };
}
