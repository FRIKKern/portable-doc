// SPDX-License-Identifier: Apache-2.0
// Fix all in folder, for `portable-doc lsp`: the command portable-doc.fixAllInFolder (and a source action on each
// doc under a workspace folder that runs it) works out, for every doc under that folder, the doc `lint --fix` would
// write, with its own fixDoc (lint-fix.js) and the lint rules, severities and skips of the portable-doc.json above
// each doc. It writes no file: it returns one WorkspaceEdit that replaces each fixed doc's text, laid out as format
// writes it (with --canonical when portable-doc.json asks), and a message counting the fixes by rule. A doc that
// would not validate once fixed, one lint --fix refuses (bad JSON, not a doc, a value a rewrite would change) and
// one open with unsaved changes are left as they are, and named. portable-doc.json's exclude globs leave docs out.
// At most MAX_FIX_DOCS docs, each at most MAX_DOC_BYTES, BATCH at a time with a yield between batches.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validate } from '@portable-doc/validate';
import { canonical } from './canonical.js';
import { jsonFiles } from './check.js';
import { CACHE_FILE } from './check-cache.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { canonicalFor } from './lsp-format.js';
import { lineStarts, positionAt } from './lsp-text.js';
import { isRenderable, parseDoc, readUtf8 } from './shared.js';
import { shown } from './words.js';

export const FIX_ALL_FOLDER = 'portable-doc.fixAllInFolder';
export const FIX_ALL_TITLE = 'Fix all in folder';
export const MAX_FIX_DOCS = 2000;
const BATCH = 50;

const tick = () => new Promise((resolve) => setImmediate(resolve));
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const rootOf = (roots, uri) => {
  let file;
  try {
    file = typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    file = null;
  }
  return file === null ? null : (roots.find((r) => under(r, file)) ?? null);
};

/** The source action for `params` (a codeAction request's) on a doc under a workspace folder, when its kind is asked for. */
export function folderFixActions(params, roots) {
  const only = params.context?.only;
  if (only && !only.some((k) => k === 'source')) return [];
  const uri = params.textDocument?.uri;
  if (!rootOf(roots, uri)) return [];
  return [{ title: FIX_ALL_TITLE, kind: 'source', command: { title: FIX_ALL_TITLE, command: FIX_ALL_FOLDER, arguments: [uri] } }];
}

// One doc's fix: { fixes, newText } when lint --fix would change it, { fixes: [] } when it would not, or { note }.
function fixOne(file, name, textOf, optionsOf) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_DOC_BYTES) return { note: `${name}: over 32 MiB, not read` };
    text = readUtf8(file);
  } catch {
    return { note: `${name}: cannot be read` };
  }
  const open = textOf(pathToFileURL(file).href);
  if (open !== undefined && open !== text) return { note: `${name}: unsaved changes, left as it is` };
  const input = parseDoc(name, text);
  if (input.failure) return { note: `${name}: ${input.failure.message}` };
  if (!isRenderable(input.doc)) return { note: `${name}: not a doc: a blocks array or { "blocks": [...] }` };
  if (lossyAt(text)) return { note: `${name}: left as it is, as a rewrite would change a value` };
  const o = optionsOf(file);
  const { fixes } = fixDoc(Array.isArray(input.doc) ? input.doc : input.doc.blocks, o.ignore, o.terms, o.headingCase);
  if (!fixes.length) return { fixes };
  if (!validate(input.doc).ok) return { note: `${name}: would not validate once fixed, left as it is` };
  const newText = laidWith(canonicalFor(file) ? canonical(input.doc) : input.doc, '  ');
  return { fixes, edit: [{ range: { start: { line: 0, character: 0 }, end: positionAt(lineStarts(text), text.length) }, newText }] };
}

/**
 * The command: for the workspace folder holding args[0] (a doc's uri), else the first one, resolves to
 * { edit, byRule, message }: `edit` a WorkspaceEdit ({ changes }) with one whole-text edit per fixed doc, null when
 * no doc changes; `byRule` the count of fixes per rule; or to { refused } with the reason. `textOf(uri)` is an open
 * doc's text in the editor, undefined when it is not open; `optionsOf(file)` the lint choices for a doc on disk.
 */
export async function fixAllInFolder(args, roots, textOf, optionsOf) {
  const root = (Array.isArray(args) && rootOf(roots, args[0])) || roots[0];
  if (!root) return { refused: `${FIX_ALL_TITLE} needs a workspace folder` };
  let files;
  try {
    files = jsonFiles(root, readConfig(root)).filter((f) => path.basename(f) !== CACHE_FILE);
  } catch (error) {
    return { refused: String(error?.message ?? error) };
  }
  if (files.length > MAX_FIX_DOCS) return { refused: `${files.length} docs is more than ${FIX_ALL_TITLE} reads (${MAX_FIX_DOCS}); give a smaller folder` };
  const changes = {};
  const byRule = {};
  const notes = [];
  let count = 0;
  for (let i = 0; i < files.length; i += BATCH) {
    if (i) await tick();
    for (const file of files.slice(i, i + BATCH)) {
      const r = fixOne(file, shown(path.relative(root, file).split(path.sep).join('/')), textOf, optionsOf);
      if (r.note) notes.push(r.note);
      if (!r.edit) continue;
      changes[pathToFileURL(file).href] = r.edit;
      for (const f of r.fixes) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
      count += r.fixes.length;
    }
  }
  const docs = Object.keys(changes).length;
  const rules = Object.entries(byRule).sort(([a], [b]) => (a < b ? -1 : 1));
  const head = count
    ? `${count} lint ${count === 1 ? 'fix' : 'fixes'} in ${docs} ${docs === 1 ? 'doc' : 'docs'}: ${rules.map(([rule, n]) => `${rule} ${n}`).join(', ')}`
    : `nothing to fix in ${files.length} ${files.length === 1 ? 'doc' : 'docs'}`;
  return { edit: docs ? { changes } : null, byRule: Object.fromEntries(rules), message: [head, ...notes].join('\n') };
}
