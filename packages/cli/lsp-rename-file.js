// SPDX-License-Identifier: Apache-2.0
// Renaming or moving a doc (or a folder of them) in the editor, for `portable-doc lsp`: workspace/willRenameFiles
// answers with one WorkspaceEdit that rewrites, in every doc under the workspace folder, each relative link to a
// moved doc (its #anchor kept, the path relative to the linking doc) and each file-name [[wikilink]] to it, with
// rewriteLinks (commands/rename.js), the rewrite portable-doc rename uses. Each edit replaces one JSON string, so
// the rest of the text stays as it is. At most MAX_RENAME_DOCS docs are read, each at most MAX_DOC_BYTES; a rename
// whose edits would touch more than MAX_RENAME_FILES files gets no edit, only a message.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isFolder, jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES, rewriteLinks } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

export const MAX_RENAME_DOCS = 5000;
export const MAX_RENAME_FILES = 1000;

/** The capability: willRename for .json files and for folders, so a folder's docs move too. */
export const fileOperations = {
  willRename: {
    filters: [
      { scheme: 'file', pattern: { glob: '**/*.json', matches: 'file' } },
      { scheme: 'file', pattern: { glob: '**/*', matches: 'folder' } },
    ],
  },
};

const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};

/** The workspace folders initialize names (workspaceFolders, else rootUri, else rootPath), as absolute paths. */
export function workspaceRoots(params) {
  const uris = Array.isArray(params?.workspaceFolders) ? params.workspaceFolders.map((f) => f?.uri) : [params?.rootUri];
  const roots = uris.map(fileOf).filter(Boolean);
  if (!roots.length && typeof params?.rootPath === 'string' && params.rootPath !== '') roots.push(path.resolve(params.rootPath));
  return roots;
}

export const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const escapeKey = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

/** Each string in `after` that differs from the one at its place in `before`: [pointer, new value]. */
function changedStrings(before, after, pointer = '', out = []) {
  if (typeof after === 'string') {
    if (before !== after) out.push([pointer, after]);
  } else if (after && typeof after === 'object' && before && typeof before === 'object') {
    for (const key of Object.keys(after)) changedStrings(before[key], after[key], `${pointer}/${escapeKey(key)}`, out);
  }
  return out;
}

/** The text edits that turn `text` (parsed as `before`) into `after`: one per JSON string that changed. */
export function textEdits(text, after) {
  const parsed = parseText(text);
  const at = pointerOffsets(parsed.body);
  const starts = lineStarts(text);
  return changedStrings(parsed.doc, after).flatMap(([pointer, value]) => {
    const start = at.get(pointer);
    if (start === undefined) return [];
    const end = valueEnd(parsed.body, start);
    return [{ range: { start: positionAt(starts, start + parsed.shift), end: positionAt(starts, end + parsed.shift) }, newText: JSON.stringify(value) }];
  });
}

/**
 * The docs under `root` as portable-doc.json leaves them: { docs: [{ uri, text, file, doc }] }, an open doc's text
 * from `openText(uri)`; a .json that is not a doc, or is over MAX_DOC_BYTES, is left out. More than MAX_RENAME_DOCS
 * files give { message } instead.
 */
export function workspaceDocs(root, openText = () => undefined) {
  let list;
  try {
    list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  } catch {
    return { docs: [] };
  }
  if (list.length > MAX_RENAME_DOCS) return { message: `${list.length} .json files under the workspace, more than ${MAX_RENAME_DOCS}` };
  const docs = [];
  for (const file of list) {
    const uri = pathToFileURL(file).href;
    let text = openText(uri);
    try {
      if (text === undefined && fs.statSync(file).size <= MAX_DOC_BYTES) text = fs.readFileSync(file, 'utf8');
    } catch {
      text = undefined;
    }
    if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) continue;
    const parsed = parseText(text);
    // A .json file that is not a doc (package.json, a bad one) holds no link to rewrite.
    if (parsed && isRenderable(parsed.doc)) docs.push({ uri, text, file, doc: parsed.doc });
  }
  return { docs };
}

/**
 * The answer to willRenameFiles: { edit } (a WorkspaceEdit, or null for nothing to rewrite) and, when the rename
 * gets no edit for a limit, `message` for the editor to show. `roots` are the workspace folders; `openText(uri)`
 * gives an open doc's text, which is read in place of the file's.
 */
export function willRenameFiles(params, roots, openText = () => undefined) {
  const moves = [];
  for (const f of params?.files ?? []) {
    const [from, to] = [fileOf(f?.oldUri), fileOf(f?.newUri)];
    if (from && to && from !== to) moves.push({ from, to, root: roots.find((r) => under(r, from)) });
  }
  const root = moves.find((m) => m.root)?.root;
  if (!root) return { edit: null };
  const read = workspaceDocs(root, openText);
  if (read.message) return { edit: null, message: `${read.message}; links to the renamed doc were not rewritten` };
  const { docs } = read;

  // Each doc moved: the file itself, or every doc under a folder, from its old path to its new one.
  const pairs = moves.flatMap((m) =>
    !/\.json$/i.test(m.from) && isFolder(m.from) ? docs.filter((d) => under(m.from, d.file)).map((d) => ({ from: d.file, to: path.join(m.to, path.relative(m.from, d.file)) })) : [{ from: m.from, to: m.to }],
  );
  if (pairs.length > MAX_RENAME_FILES) return { edit: null, message: `the rename moves ${pairs.length} docs, more than ${MAX_RENAME_FILES}; links to them were not rewritten` };

  // rewriteLinks works in place, so it gets copies; each moved doc then takes its new path, so the next move
  // resolves its links from where it will be.
  const work = docs.map((d) => ({ file: d.file, doc: structuredClone(d.doc), source: d }));
  for (const { from, to } of pairs) {
    if (!work.some((w) => w.file === from)) continue;
    rewriteLinks(work, from, to);
    for (const w of work) if (w.file === from) w.file = to;
  }
  const changes = {};
  for (const w of work) {
    const edits = textEdits(w.source.text, w.doc);
    if (edits.length) changes[w.source.uri] = edits;
  }
  const touched = Object.keys(changes).length;
  if (touched > MAX_RENAME_FILES) return { edit: null, message: `the rename would rewrite links in ${touched} files, more than ${MAX_RENAME_FILES}; none were rewritten` };
  return { edit: touched ? { changes } : null };
}
