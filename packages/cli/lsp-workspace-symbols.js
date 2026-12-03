// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folder whose text
// holds the query, case and accents folded as search (and MCP find) fold them, each with its file and range. The index is built
// once, on the first query, from at most MAX_WORKSPACE_DOCS docs each at most MAX_DOC_BYTES (BATCH at a time with a
// yield between), and then kept by file: an open doc's live text replaces its entry as it is typed, and a file
// changed on disk is read again alone, so a query never reads the folder again.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { documentSymbols } from './lsp-symbols.js';
import { BATCH, MAX_WORKSPACE_DOCS } from './lsp-workspace.js';
import { fold } from './search-index.js';

export const MAX_SYMBOLS = 200;

const tick = () => new Promise((resolve) => setImmediate(resolve));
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

/** Each heading of `text` with its range, the nested outline flattened in document order: [{ name, folded, range }]. */
function headingsOf(text) {
  const out = [];
  const walk = (list) => {
    for (const s of list) {
      out.push({ name: s.name, folded: fold(s.name), range: s.selectionRange });
      walk(s.children);
    }
  };
  walk(documentSymbols(text));
  return out;
}

/** The folder index. `textOf(uri)` is an open doc's live text, or undefined; open text wins over the file on disk. */
export function workspaceSymbols(textOf) {
  let roots = [];
  // uri → { file, headings }, in the order the folder lists them.
  const index = new Map();
  let building = null;

  const rootOf = (file) => roots.find((r) => under(r, file));
  const inWorkspace = (file) => {
    if (!file || !/\.json$/i.test(file) || path.basename(file) === CONFIG_FILE) return false;
    const root = rootOf(file);
    if (!root) return false;
    try {
      return !excluder(configAt(root))(file);
    } catch {
      return true;
    }
  };
  const readText = (file) => {
    try {
      return fs.statSync(file).size <= MAX_DOC_BYTES ? fs.readFileSync(file, 'utf8') : null;
    } catch {
      return null;
    }
  };
  const put = (file, text) => {
    const uri = pathToFileURL(file).href;
    if (!index.has(uri) && index.size >= MAX_WORKSPACE_DOCS) return;
    index.set(uri, { file, headings: text === null ? [] : headingsOf(text) });
  };
  const build = async () => {
    const files = [];
    for (const root of roots) {
      try {
        for (const f of jsonFiles(root, configAt(root))) if (files.length < MAX_WORKSPACE_DOCS) files.push(path.resolve(f));
      } catch {
        // a root that cannot be walked has no docs
      }
    }
    for (let i = 0; i < files.length; i += BATCH) {
      if (i) await tick();
      for (const file of files.slice(i, i + BATCH)) {
        const uri = pathToFileURL(file).href;
        // An entry made while building (an edit, a change on disk) is newer than this read.
        if (!index.has(uri)) put(file, textOf(uri) ?? readText(file));
      }
    }
  };
  const ready = () => (building ??= build());

  return {
    /** The client's workspace folders. */
    start(folders) {
      roots = folders;
    },
    /** An open doc's text, as opened or typed: its entry is replaced, no other file is read. */
    edited(uri, text) {
      const file = fileOf(uri);
      if (building && inWorkspace(file)) put(file, text);
    },
    /** A doc closed in the editor: its entry comes from disk again. */
    closed(uri) {
      const file = fileOf(uri);
      if (building && inWorkspace(file)) put(file, readText(file));
    },
    /** workspace/didChangeWatchedFiles: each changed file read again alone, a deleted one dropped; open docs keep their live text. */
    changed(params) {
      if (!building) return;
      for (const c of params?.changes ?? []) {
        const file = fileOf(c?.uri);
        if (!file) continue;
        const uri = pathToFileURL(file).href;
        if (c.type === 3 || !inWorkspace(file)) index.delete(uri);
        else if (textOf(uri) === undefined) put(file, readText(file));
      }
    },
    /** workspace/symbol: the headings whose folded text holds the folded query, at most MAX_SYMBOLS, each with its file. */
    async query(params) {
      await ready();
      const wanted = fold(String(params?.query ?? '').replace(/\s+/g, ' ').trim());
      const out = [];
      for (const [uri, { file, headings }] of index) {
        const root = rootOf(file);
        for (const h of headings) {
          if (!h.folded.includes(wanted)) continue;
          out.push({ name: h.name, kind: 15, location: { uri, range: h.range }, containerName: root ? path.relative(root, file).split(path.sep).join('/') : path.basename(file) });
          if (out.length >= MAX_SYMBOLS) return out;
        }
      }
      return out;
    },
  };
}
