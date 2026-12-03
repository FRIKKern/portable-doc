// SPDX-License-Identifier: Apache-2.0
// Renaming a tag in `portable-doc lsp`: prepareRename and rename on a #tag node's name or a string in meta.tags.
// The tag is the path up to the part under the cursor (on "ops" in ops/oncall it is ops), and the rename answers
// with one WorkspaceEdit that rewrites it in every doc under the workspace folder with retag, the rewrite
// portable-doc tags --rename uses: meta.tags with no tag repeated, and each #tag node, nested ones too (renaming ops
// turns #ops/oncall into #operations/oncall). A new name some doc already uses merges into it, and says so.
// At most MAX_TAG_DOCS docs are read, each at most MAX_DOC_BYTES.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { retag, tagsOf } from './commands/tags.js';
import { textEdits } from './lsp-rename-file.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { shown } from './words.js';

export const MAX_TAG_DOCS = 5000;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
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

/** The tag at `position`: { doc, tag, whole, start, end, starts }, start and end the offsets of the part renamed, whole the full tag; else null. */
export function tagAt(text, position) {
  const parsed = parseText(text);
  if (!parsed || (!isMap(parsed.doc) && !Array.isArray(parsed.doc))) return null;
  const at = pointerOffsets(parsed.body);
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position) - parsed.shift;
  for (const t of tagsOf(parsed.doc)) {
    const pointer = t.meta ? `${t.at}/${t.index}` : `${t.at}/${typeof t.node.name === 'string' ? 'name' : 'attrs/name'}`;
    const start = at.get(pointer);
    if (start === undefined) continue;
    const end = valueEnd(parsed.body, start);
    if (offset < start || offset > end) continue;
    // Plain text between the quotes maps a cursor to its part; an escaped one renames the whole tag.
    const plain = parsed.body.slice(start, end) === JSON.stringify(t.tag);
    const cut = plain ? t.tag.indexOf('/', Math.max(0, offset - start - 1)) : -1;
    const tag = cut < 0 ? t.tag : t.tag.slice(0, cut);
    const from = start + 1 + parsed.shift;
    return { doc: parsed.doc, tag, whole: t.tag, starts, start: from, end: plain ? from + tag.length : end - 1 + parsed.shift };
  }
  return null;
}

/** The range of the tag (or its part) and the tag, when `position` is on a #tag node's name or a meta.tags entry; else null. */
export function prepareTagRename(text, position) {
  const t = tagAt(text, position);
  return t && { range: { start: positionAt(t.starts, t.start), end: positionAt(t.starts, t.end) }, placeholder: t.tag };
}

/** The docs under the workspace folder holding `own.file`, `own` in its place: [{ uri, text, doc }], or { refused } over the limit. */
function folderDocs(own, roots, openText) {
  const root = own.file === null ? undefined : roots.find((r) => under(r, own.file));
  let list = [];
  try {
    if (root) list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  } catch {
    list = [];
  }
  if (list.length > MAX_TAG_DOCS) return { refused: `${list.length} .json files under the workspace, more than ${MAX_TAG_DOCS}; the tag was not renamed` };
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
    if (parsed && (isMap(parsed.doc) || Array.isArray(parsed.doc))) docs.push({ uri, text, doc: parsed.doc });
  }
  return docs;
}

/** The edits that turn `text` (parsed as `before`) into `after`: meta.tags as one new list, every other string in its place. */
function tagEdits(text, before, after) {
  const tags = isMap(before) && isMap(before.meta) && Array.isArray(before.meta.tags) ? before.meta.tags : undefined;
  const next = tags && after.meta.tags;
  if (tags) after.meta.tags = tags;
  const edits = textEdits(text, after);
  if (!tags || JSON.stringify(next) === JSON.stringify(tags)) return edits;
  const parsed = parseText(text);
  const start = pointerOffsets(parsed.body).get('/meta/tags');
  const starts = lineStarts(text);
  const range = { start: positionAt(starts, start + parsed.shift), end: positionAt(starts, valueEnd(parsed.body, start) + parsed.shift) };
  return [{ range, newText: JSON.stringify(next) }, ...edits];
}

/**
 * The rename of the tag at `position` to `to` across the workspace folder: { edit, notice } (notice set when the new
 * tag is one some doc already uses, so the two merge), { refused }, or null when `position` is not on a tag.
 * `roots` are the workspace folders; `openText(uri)` gives an open doc's text, read in place of the file's.
 */
export function renameTag(text, uri, position, to, roots, openText = () => undefined) {
  const t = tagAt(text, position);
  if (!t) return null;
  const next = typeof to === 'string' ? to.trim().replace(/^#/, '') : '';
  if (next === '' || /\s/.test(next) || /^\/|\/$|\/\//.test(next)) return { refused: `${shown(String(to))} is not a tag: give one word, or words joined by /, with no spaces` };
  if (next === t.tag) return { edit: { changes: {} } };
  const docs = folderDocs({ uri, file: fileOf(uri), text, doc: t.doc }, roots, openText);
  if (docs.refused) return docs;
  const moved = (tag) => tag === t.tag || tag.startsWith(`${t.tag}/`);
  let merged = false;
  const changes = {};
  for (const d of docs) {
    const after = structuredClone(d.doc);
    const used = [...tagsOf(after)].map((x) => x.tag);
    if (!merged) merged = used.some((tag) => !moved(tag) && (tag === next || tag.startsWith(`${next}/`)));
    if (!used.some(moved)) continue;
    retag(after, t.tag, next);
    const edits = tagEdits(d.text, d.doc, after);
    if (edits.length) changes[d.uri] = edits;
  }
  return { edit: { changes }, notice: merged ? `#${next} is already a tag, so #${t.tag} merges into it` : undefined };
}
