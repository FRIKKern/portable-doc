// SPDX-License-Identifier: Apache-2.0
// Renaming a doc's title in `portable-doc lsp`. prepareRename and rename on the doc's "title" value answer
// with one WorkspaceEdit: the new title, the first h1 when its words are the old title, and every [[wikilink]]
// in a doc under the workspace folder that names this doc by its title, as links --check resolves it
// (wikiTarget, wikilink-links.js, the rule MCP rename_doc's title follows), its #heading and |words kept.
// A title another doc already has, as its title or its file name, is refused, as a [[link]] to it would then
// name two docs. At most MAX_TITLE_DOCS docs are read, each at most MAX_DOC_BYTES; each edit replaces one JSON
// string (textEdits, lsp-rename-file.js).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { eachBlock } from './block-walk.js';
import { jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { outline } from './doc-anchors.js';
import { isRenderable } from './shared.js';
import { textEdits } from './lsp-rename-file.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { wikiTarget } from './wikilink-links.js';
import { wikiPages, wikilinks } from './wikilinks.js';
import { shown } from './words.js';

export const MAX_TITLE_DOCS = 5000;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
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
// A [[target]]'s page: the words before its #heading or |words.
const pageCut = (target) => {
  const cut = target.search(/[#|]/);
  return cut < 0 ? target.length : cut;
};

/** The doc's "title" value under `position`: { title, doc, text, range of its words }, else null. */
function titleAt(text, position) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || !isMap(parsed.doc) || typeof parsed.doc.title !== 'string') return null;
  const start = pointerOffsets(parsed.body).get('/title');
  if (start === undefined) return null;
  const starts = lineStarts(text);
  const [from, to] = [start + parsed.shift, valueEnd(parsed.body, start) + parsed.shift];
  const offset = offsetAt(text, starts, position);
  if (offset < from || offset > to) return null;
  return { title: parsed.doc.title, doc: parsed.doc, range: { start: positionAt(starts, from + 1), end: positionAt(starts, to - 1) } };
}

/** prepareRename on a doc's title value: its range and words; null when `position` is not on it. */
export function prepareTitleRename(text, position) {
  const t = titleAt(text, position);
  return t && { range: t.range, placeholder: t.title };
}

/** The docs under the workspace folder holding `file` (open text read first), with this one's `text`: [{ uri, file, text, doc }], else { refused }. */
function workspaceDocs(uri, file, text, doc, roots, openText) {
  const root = file && roots.find((r) => under(r, file));
  let list = [];
  try {
    if (root) list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  } catch {
    list = [];
  }
  if (list.length > MAX_TITLE_DOCS) return { refused: `${list.length} .json files under the workspace, more than ${MAX_TITLE_DOCS}; the title was not renamed` };
  const docs = [{ uri, file: file ?? '-', text, doc }];
  for (const f of list) {
    if (f === file) continue;
    const u = pathToFileURL(f).href;
    let t = openText(u);
    try {
      if (t === undefined && fs.statSync(f).size <= MAX_DOC_BYTES) t = fs.readFileSync(f, 'utf8');
    } catch {
      t = undefined;
    }
    if (t === undefined || Buffer.byteLength(t, 'utf8') > MAX_DOC_BYTES) continue;
    const parsed = parseText(t);
    if (parsed && isRenderable(parsed.doc)) docs.push({ uri: u, file: f, text: t, doc: parsed.doc });
  }
  return { docs };
}

/** The first h1 of `doc` (changed in place) given `to` when its words are `old` and it holds them in one string. */
function renameH1(doc, old, to) {
  const h1 = outline(blocksOf(doc)).find((h) => h.level === 1);
  if (!h1 || h1.text !== old.trim()) return;
  let block;
  eachBlock(blocksOf(doc), (b, p) => {
    if (!block && p === h1.path) block = b;
  });
  if (typeof block?.text === 'string') block.text = to;
  else if (Array.isArray(block?.content) && block.content.length === 1 && typeof block.content[0]?.value === 'string') block.content[0].value = to;
}

/**
 * The WorkspaceEdit renaming the title under `position` to `to`: the title, the h1 that repeats it, and each
 * [[wikilink]] naming this doc by its title in the docs under `roots`; null when `position` is not on the
 * title, { refused } for a title that cannot be. `openText(uri)` gives an open doc's text.
 */
export function renameTitle(text, uri, position, to, roots, openText = () => undefined) {
  const t = titleAt(text, position);
  if (!t) return null;
  const name = typeof to === 'string' ? to.trim() : '';
  if (name === '' || /[#|[\]\n\r]/.test(name)) return { refused: `${shown(String(to))} is not a title a [[wikilink]] can name: give some words, with no #, |, brackets or line breaks` };
  if (name === t.title.trim()) return { changes: {} };
  const file = fileOf(uri);
  const found = workspaceDocs(uri, file, text, t.doc, roots, openText);
  if (found.refused) return found;
  const pages = wikiPages(found.docs);
  const own = pages[0];
  const key = name.toLowerCase();
  const clash = pages.find((p) => p !== own && p.keys.has(key));
  if (clash) return { refused: `${shown(path.basename(clash.file))} already has the title or file name ${shown(name)}; a [[${name}]] link would name two docs` };

  const old = t.title.trim().toLowerCase();
  const changes = {};
  // Each doc was parsed for this rename alone and pages were read before any change, so the docs change in
  // place and each link resolves as it did; only a doc with something changed is read for its text edits.
  for (const [i, d] of found.docs.entries()) {
    let moved = i === 0;
    if (i === 0) {
      d.doc.title = name;
      renameH1(d.doc, t.title, name);
    }
    for (const w of wikilinks(blocksOf(d.doc))) {
      const cut = pageCut(w.target);
      const page = w.target.slice(0, cut).trim();
      // A link by file name still finds the doc; only one that finds it by its title moves.
      if (page.toLowerCase() !== old || page.toLowerCase() === own.base || wikiTarget(page, pages, undefined)?.page !== own) continue;
      w.set(name + w.target.slice(cut));
      moved = true;
    }
    const edits = moved ? textEdits(d.text, d.doc) : [];
    if (edits.length) changes[d.uri] = edits;
  }
  return { changes };
}
