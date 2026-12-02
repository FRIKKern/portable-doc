// SPDX-License-Identifier: Apache-2.0
// Workspace symbols for `portable-doc lsp`: the headings of every doc under the workspace folders,
// read once into an index and then kept by the server per changed file (an edit, a close, a watched
// file), so a query never rereads the folder. A query matches a heading whose text holds it, case
// and accents folded as find folds them. At most MAX_DOCS .json files are read, each at most
// MAX_DOC_BYTES, and a query answers at most MAX_SYMBOLS headings.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pointerOffsets } from './check-sarif.js';
import { CONFIG_FILE } from './config.js';
import { filesUnder } from './check.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { fold } from './search-index.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt } from './lsp-text.js';

export const MAX_DOCS = 5000;
export const MAX_SYMBOLS = 200;
const STRING = 15;

const folded = (text) => fold(text.replace(/\s+/g, ' ').trim());

/** The headings of a doc's text: [{ name, match, line, character }]; none for bad JSON or a file that is not a doc. */
export function headingsOf(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const out = [];
  for (const h of outline(Array.isArray(doc) ? doc : doc.blocks)) {
    const at = offsets.get(docPointer(doc, h.path));
    if (at === undefined) continue;
    const name = h.text || '(no text)';
    out.push({ name, match: folded(name), ...positionAt(starts, at + shift) });
  }
  return out;
}

/**
 * The index of the docs under `roots` (folder paths): `update(file, text)` takes a file's new text
 * (null when it is gone), `query(words)` answers LSP SymbolInformation. The folders are read on the
 * first query; `read(file)` gives a file's text (null when it cannot be read or is over the limit).
 */
export function folderIndex(roots, { read = readDoc, maxDocs = MAX_DOCS } = {}) {
  const entries = new Map();
  let built = false;
  const build = () => {
    built = true;
    let reads = 0;
    for (const root of roots) {
      let files = [];
      try {
        files = filesUnder(root, ['.json'], '.json', (file) => path.basename(file) === CONFIG_FILE);
      } catch {
        // a folder with no .json file, or one that cannot be read, has no symbols
      }
      for (const file of files) {
        if (entries.has(file)) continue; // the editor's text came first
        if (reads++ >= maxDocs) return;
        const text = read(file);
        entries.set(file, text === null ? [] : headingsOf(text));
      }
    }
  };
  const inside = (file) => roots.some((root) => !path.relative(root, file).startsWith('..') && !path.isAbsolute(path.relative(root, file)));
  return {
    update(file, text) {
      if (!file || !/\.json$/i.test(file) || !inside(file)) return;
      if (text === null) entries.delete(file);
      else entries.set(file, headingsOf(text));
    },
    query(words) {
      if (!built) build();
      const want = folded(String(words ?? ''));
      const out = [];
      for (const file of [...entries.keys()].sort()) {
        for (const h of entries.get(file)) {
          if (!h.match.includes(want)) continue;
          const start = { line: h.line, character: h.character };
          out.push({ name: h.name, kind: STRING, location: { uri: pathToFileURL(file).href, range: { start, end: start } }, containerName: path.basename(file) });
          if (out.length >= MAX_SYMBOLS) return out;
        }
      }
      return out;
    },
  };
}

/** A file's text from disk; null when it cannot be read or is over MAX_DOC_BYTES. */
export function readDoc(file) {
  try {
    if (fs.statSync(file).size > MAX_DOC_BYTES) return null;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
