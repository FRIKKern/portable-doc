// SPDX-License-Identifier: Apache-2.0
// Renaming a doc's title in `portable-doc lsp`: prepareRename and rename on the doc's "title" value. A [[Title]]
// wikilink names a doc by its title, as links --check resolves it (wikilinks.js), so the rename answers with one
// WorkspaceEdit that sets the new title, the first level-1 heading too when its words are the old title, and every
// wikilink in a doc under the workspace folder that names this doc by its title, its #heading and |words kept (the
// words it shows from its alias or children stay too). A link by file name still resolves and is left. A new title another doc
// has as its title or file name is refused. At most MAX_TITLE_DOCS docs are read, each at most MAX_DOC_BYTES.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { textEdits } from './lsp-rename-file.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { wikiPages, wikilinks } from './wikilinks.js';
import { shown } from './words.js';

export const MAX_TITLE_DOCS = 5000;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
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

/** The doc's "title" value when `position` is on it: { doc, title, start, end, starts }; else null. */
function titleAt(text, position) {
  const parsed = parseText(text);
  if (!parsed || !isMap(parsed.doc) || !isRenderable(parsed.doc) || typeof parsed.doc.title !== 'string') return null;
  const start = pointerOffsets(parsed.body).get('/title');
  if (start === undefined) return null;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const at = { start: start + parsed.shift, end: valueEnd(parsed.body, start) + parsed.shift };
  return offset >= at.start && offset <= at.end ? { doc: parsed.doc, title: parsed.doc.title, starts, ...at } : null;
}

/** The range inside the title's quotes and the title, when `position` is on the "title" value; else null. */
export function prepareTitleRename(text, position) {
  const t = titleAt(text, position);
  return t && { range: { start: positionAt(t.starts, t.start + 1), end: positionAt(t.starts, t.end - 1) }, placeholder: t.title };
}

/** The first level-1 heading's words set to `to` when they are `from`, in `doc` (changed in place). */
function retitleHeading(doc, from, to) {
  let first;
  eachBlock(blocksOf(doc), (b) => {
    if (!first && isHeading(b) && levelOf(b) === 1) first = b;
  });
  if (!first) return;
  if (typeof first.text === 'string') {
    if (first.text.trim() === from) first.text = to;
    return;
  }
  const spans = Array.isArray(first.content) ? first.content : [];
  if (spans.length === 1 && isMap(spans[0]) && spans[0].type === 'text' && typeof spans[0].value === 'string' && spans[0].value.trim() === from) spans[0].value = to;
}

/** The docs under the workspace folder holding `own.file`, in the order links --check reads them, `own` in its place: [{ uri, file, text, doc }], or { refused } over the limit. */
function folderDocs(own, roots, openText) {
  const root = own.file === null ? undefined : roots.find((r) => under(r, own.file));
  let list = [];
  try {
    if (root) list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  } catch {
    list = [];
  }
  if (list.length > MAX_TITLE_DOCS) return { refused: `${list.length} .json files under the workspace, more than ${MAX_TITLE_DOCS}; the title was not renamed` };
  if (!list.includes(own.file)) return [own];
  const docs = [];
  for (const f of list) {
    if (f === own.file) {
      docs.push(own);
      continue;
    }
    const uri = pathToFileURL(f).href;
    let text = openText(uri);
    try {
      if (text === undefined && fs.statSync(f).size <= MAX_DOC_BYTES) text = fs.readFileSync(f, 'utf8');
    } catch {
      text = undefined;
    }
    if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) continue;
    const parsed = parseText(text);
    if (parsed && isRenderable(parsed.doc)) docs.push({ uri, file: f, text, doc: parsed.doc });
  }
  return docs;
}

/**
 * The WorkspaceEdit renaming the title at `position` to `to`, with every [[Title]] wikilink to this doc under the
 * workspace folder rewritten; { refused } for a title another doc has; null when `position` is not on the title.
 * `roots` are the workspace folders; `openText(uri)` gives an open doc's text, read in place of the file's.
 */
export function renameTitle(text, uri, position, to, roots, openText = () => undefined) {
  const t = titleAt(text, position);
  if (!t) return null;
  const next = typeof to === 'string' ? to.trim() : '';
  if (next === '' || /[[\]#|]/.test(next)) return { refused: `${shown(String(to))} is not a title a [[wikilink]] can name: give words, with no [, ], # or |` };
  if (next === t.title) return { changes: {} };
  const old = t.title.trim();
  const self = { uri, file: fileOf(uri), text, doc: t.doc };
  const docs = folderDocs(self, roots, openText);
  if (docs.refused) return docs;
  const pages = wikiPages(docs.map((d) => ({ file: d.file ?? '-', doc: d.doc })));
  const own = pages[docs.indexOf(self)];
  const taken = pages.find((p) => p !== own && p.keys.has(next.toLowerCase()));
  if (taken) {
    const name = path.relative(roots.find((r) => under(r, taken.file)) ?? path.dirname(taken.file), taken.file);
    // names is [title, file name], either left out when blank: the first is the title when the doc has one.
    const titled = (taken.names.length === 2 || taken.base === '') && taken.names[0].toLowerCase() === next.toLowerCase();
    return { refused: `${shown(name)} already has the ${titled ? 'title' : 'file name'} ${shown(next)}; a [[${next}]] link would name it, so the title was not renamed` };
  }

  // A [[page]] resolves to the first doc with that title or file name, as links --check finds it; a link that names
  // this doc by its file name still does after the rename, so only those by its title move.
  const key = old.toLowerCase();
  const byTitle = old !== '' && key !== own.base && pages.find((p) => p.keys.has(key)) === own;
  const changes = {};
  for (const d of docs) {
    const after = structuredClone(d.doc);
    if (d === self) {
      after.title = next;
      retitleHeading(after, old, next);
    }
    if (byTitle) {
      for (const w of wikilinks(blocksOf(after))) {
        const cut = w.target.search(/[#|]/);
        const page = (cut < 0 ? w.target : w.target.slice(0, cut)).trim();
        if (page.toLowerCase() === key) w.set(next + (cut < 0 ? '' : w.target.slice(cut)));
      }
    }
    const edits = textEdits(d.text, after);
    if (edits.length) changes[d.uri] = edits;
  }
  return { changes };
}
