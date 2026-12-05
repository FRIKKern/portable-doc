// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings, titles, block ids and tags of every doc under the workspace folder
// that match the query, case and accents folded as search (and MCP find) fold them, each with its file and range: the name
// itself, then its start, a word start, anywhere in it, then its letters in order; headings and titles before ids and tags
// on a tie, each tag once with the number of docs using it, at its first use. The index is built
// once, on the first query, from at most MAX_WORKSPACE_DOCS docs each at most MAX_DOC_BYTES (BATCH at a time with a
// yield between), and then kept by file: an open doc's live text replaces its entry as it is typed, and a file
// changed on disk is read again alone, so a query never reads the folder again.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { pointerOffsets } from './check-sarif.js';
import { isRenderable } from './shared.js';
import { documentSymbols } from './lsp-symbols.js';
import { lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';
import { BATCH, MAX_WORKSPACE_DOCS } from './lsp-workspace.js';
import { fold } from './search-index.js';
import { tagsOf } from './tags-core.js';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';

export const MAX_SYMBOLS = 200;
const FILE = 1;
const FIELD = 8;
const STRING = 15;
const KEY = 20;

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

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const escapeKey = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');
const item = (name, kind, range, type) => ({ name, folded: fold(name), kind, range, type });

/** The symbols of `text`: its title, headings in document order and the ids of its other blocks as items, and its tags. */
function symbolsOf(text) {
  const items = [];
  const tags = [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return { items, tags };
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  let starts;
  const rangeOf = (pointer) => {
    const start = offsets.get(pointer);
    if (start === undefined) return null;
    starts ??= lineStarts(text);
    return { start: positionAt(starts, start + shift), end: positionAt(starts, valueEnd(body, start) + shift) };
  };
  if (isMap(doc)) {
    const at = [['/title', doc.title], ['/meta/title', isMap(doc.meta) ? doc.meta.title : undefined]].find(([, t]) => typeof t === 'string' && t.trim() !== '');
    const range = at && rangeOf(at[0]);
    if (range) items.push(item(at[1].trim(), FILE, range));
  }
  const walk = (list) => {
    for (const s of list) items.push(item(s.name, STRING, s.selectionRange)), walk(s.children);
  };
  walk(documentSymbols(text));
  const ids = (v, at, depth) => {
    if (depth >= MAX_VALUE_DEPTH || v === null || typeof v !== 'object') return;
    if (typeof v.type === 'string' && v.type !== 'heading' && typeof v.id === 'string' && v.id !== '') {
      const range = rangeOf(`${at}/id`);
      if (range) items.push(item(v.id, FIELD, range, v.type));
    }
    if (Array.isArray(v)) for (let i = 0; i < v.length; i++) ids(v[i], `${at}/${i}`, depth + 1);
    else for (const [k, x] of Object.entries(v)) ids(x, `${at}/${escapeKey(k)}`, depth + 1);
  };
  if (Array.isArray(doc)) ids(doc, '', 0);
  else ids(doc.blocks, '/blocks', 0);
  const seen = new Set();
  for (const t of tagsOf(doc)) {
    if (seen.has(t.tag)) continue;
    const range = rangeOf(t.meta ? `${t.at}/${t.index}` : t.at);
    if (range) seen.add(t.tag), tags.push({ tag: t.tag, range });
  }
  return { items, tags };
}

/** How well `folded` matches `wanted`, 0 best: the same, its start, a word start, anywhere, its letters in order; -1 for no match. */
function score(folded, wanted) {
  if (folded === wanted) return 0;
  if (folded.startsWith(wanted)) return 1;
  for (let at = folded.indexOf(wanted); at !== -1; at = folded.indexOf(wanted, at + 1)) if (!/[\p{L}\p{N}]/u.test(folded[at - 1])) return 2;
  if (folded.includes(wanted)) return 3;
  let i = 0;
  for (let k = 0; k < folded.length && i < wanted.length; k++) if (folded[k] === wanted[i]) i++;
  return i === wanted.length ? 4 : -1;
}

/** The folder index. `textOf(uri)` is an open doc's live text, or undefined; open text wins over the file on disk. */
export function workspaceSymbols(textOf) {
  let roots = [];
  // uri → { file, items, tags }, in the order the folder lists them.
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
    index.set(uri, { file, ...(text === null ? { items: [], tags: [] } : symbolsOf(text)) });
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
    /** workspace/symbol: the symbols that match the folded query, best first, at most MAX_SYMBOLS, each with its file. */
    async query(params) {
      await ready();
      const wanted = fold(String(params?.query ?? '').replace(/\s+/g, ' ').trim());
      const found = [];
      const tags = new Map();
      const where = (file) => {
        const root = rootOf(file);
        return root ? path.relative(root, file).split(path.sep).join('/') : path.basename(file);
      };
      for (const [uri, { file, items, tags: own }] of index) {
        for (const s of items) {
          const rank = score(s.folded, wanted);
          if (rank === -1) continue;
          const name = where(file);
          found.push({ rank, late: s.kind === FIELD, symbol: { name: s.name, kind: s.kind, location: { uri, range: s.range }, containerName: s.type ? `${s.type} · ${name}` : name } });
        }
        for (const t of own) {
          const seen = tags.get(t.tag);
          if (seen) seen.count++;
          else tags.set(t.tag, { count: 1, uri, file, range: t.range });
        }
      }
      for (const [tag, t] of tags) {
        const name = `#${tag}`;
        const rank = score(fold(name), wanted);
        if (rank === -1) continue;
        found.push({ rank, late: true, symbol: { name, kind: KEY, location: { uri: t.uri, range: t.range }, containerName: `${t.count} doc${t.count === 1 ? '' : 's'} · ${where(t.file)}` } });
      }
      // A stable sort: on a tie, headings and titles first, then the folder's order.
      found.sort((a, b) => a.rank - b.rank || a.late - b.late);
      const out = [];
      for (const f of found) {
        if (out.length >= MAX_SYMBOLS) break;
        out.push(f.symbol);
      }
      return out;
    },
  };
}
