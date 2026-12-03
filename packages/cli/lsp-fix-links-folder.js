// SPDX-License-Identifier: Apache-2.0
// Fix dead links in folder, for `portable-doc lsp`: the command portable-doc.fixLinksInFolder (and a source action on
// each doc under a workspace folder that runs it) works out, for every doc under that folder, the rewrites
// `links --check --fix` would make, with its own fixLinks (links-fix.js): each relative .json path, #anchor and
// [[wikilink]] with exactly one clear match. It writes no file: it returns one WorkspaceEdit that replaces each fixed
// doc's text, laid out as format writes it (with --canonical when portable-doc.json asks), and a message listing the
// dead links left because no single match exists. Web addresses are never checked or fetched. portable-doc.json's
// exclude globs leave docs out; a doc open with unsaved changes is left as it is. At most MAX_FIX_DOCS docs, each at
// most MAX_DOC_BYTES, BATCH at a time with a yield between batches.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canonical } from './canonical.js';
import { jsonFiles } from './check.js';
import { CACHE_FILE } from './check-cache.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { laidWith } from './format-indent.js';
import { fixLinks } from './links-fix.js';
import { canonicalFor } from './lsp-format.js';
import { lineStarts, positionAt } from './lsp-text.js';
import { readUtf8 } from './shared.js';
import { shown } from './words.js';

export const FIX_LINKS_FOLDER = 'portable-doc.fixLinksInFolder';
export const FIX_LINKS_TITLE = 'Fix dead links in folder';
export const MAX_FIX_DOCS = 2000;
// The left links the message names one by one; the rest are counted.
const MAX_LISTED = 20;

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
/** The workspace folder in `roots` holding the doc at `uri`, or null. */
export const rootOf = (roots, uri) => {
  const file = fileOf(uri);
  return file === null ? null : (roots.find((r) => under(r, file)) ?? null);
};

/** The source action for `params` (a codeAction request's) on a doc under a workspace folder, when its kind is asked for. */
export function folderLinkActions(params, roots) {
  const only = params.context?.only;
  if (only && !only.some((k) => k === 'source')) return [];
  const uri = params.textDocument?.uri;
  if (!rootOf(roots, uri)) return [];
  return [{ title: FIX_LINKS_TITLE, kind: 'source', command: { title: FIX_LINKS_TITLE, command: FIX_LINKS_FOLDER, arguments: [uri] } }];
}

/**
 * The command: for the workspace folder holding args[0] (a doc's uri), else the first one, resolves to
 * { edit, fixed, left, message }: `edit` a WorkspaceEdit ({ changes }) with one whole-text edit per fixed doc,
 * `fixed` the links it rewrites ({ file, path, from, to }), `left` the dead links it leaves ({ file, href, path });
 * or to { refused } with the reason. `textOf(uri)` is an open doc's text in the editor, undefined when it is not open.
 */
export async function fixLinksInFolder(args, roots, textOf) {
  const root = (Array.isArray(args) && rootOf(roots, args[0])) || roots[0];
  if (!root) return { refused: `${FIX_LINKS_TITLE} needs a workspace folder` };
  let files;
  try {
    files = jsonFiles(root, readConfig(root)).filter((f) => path.basename(f) !== CACHE_FILE);
  } catch (error) {
    return { refused: String(error?.message ?? error) };
  }
  if (files.length > MAX_FIX_DOCS) return { refused: `${files.length} docs is more than ${FIX_LINKS_TITLE} reads (${MAX_FIX_DOCS}); give a smaller folder` };
  const notes = [];
  const name = (file) => shown(path.relative(root, file).split(path.sep).join('/'));
  const inputs = files.filter((file) => {
    let size;
    try {
      size = fs.statSync(file).size;
    } catch {
      return false;
    }
    if (size <= MAX_DOC_BYTES) return true;
    notes.push(`${name(file)}: over 32 MiB, not read`);
    return false;
  });
  // fixLinks names each row by its input as shown; the message names it from the folder.
  const names = new Map(inputs.map((file) => [shown(file), name(file)]));
  const nameOf = (row) => names.get(row) ?? row;
  const changes = {};
  const written = new Set();
  const write = (file, doc) => {
    const uri = pathToFileURL(file).href;
    const text = readUtf8(file);
    const open = textOf(uri);
    if (open !== undefined && open !== text) return notes.push(`${name(file)}: unsaved changes, left as it is`);
    const newText = laidWith(canonicalFor(file) ? canonical(doc) : doc, '  ');
    changes[uri] = [{ range: { start: { line: 0, character: 0 }, end: positionAt(lineStarts(text), text.length) }, newText }];
    written.add(shown(file));
  };
  const io = { stdout() {}, stderr: (s) => notes.push(s.trimEnd().split(shown(`${root}${path.sep}`)).join('')) };
  const { fixed, left, errors } = await fixLinks(inputs, io, { write, pause: tick });
  const kept = fixed.filter((f) => written.has(f.file));
  const leftRows = [...left, ...fixed.filter((f) => !written.has(f.file)).map((f) => ({ file: f.file, href: f.from, path: f.path }))].map((l) => ({ file: nameOf(l.file), href: l.href, path: l.path }));
  for (const e of errors) notes.push(`${nameOf(e.file)}: ${e.message}`);
  const docs = Object.keys(changes).length;
  const lines = [`${kept.length} dead ${kept.length === 1 ? 'link' : 'links'} fixed in ${docs} ${docs === 1 ? 'doc' : 'docs'}, ${leftRows.length} left with no single match`];
  for (const l of leftRows.slice(0, MAX_LISTED)) lines.push(`${l.file}: ${shown(l.href)} at ${shown(l.path)}`);
  if (leftRows.length > MAX_LISTED) lines.push(`and ${leftRows.length - MAX_LISTED} more`);
  return {
    edit: { changes },
    fixed: kept.map((f) => ({ file: nameOf(f.file), path: f.path, from: f.from, to: f.to })),
    left: leftRows,
    message: [...lines, ...notes].join('\n'),
  };
}
