// SPDX-License-Identifier: Apache-2.0
// Fix all in folder for `portable-doc lsp`: the command portable-doc.fixAllInFolder computes, for every doc under a
// workspace folder, the doc lint --fix would write (the docs lint --fix picks there, with the portable-doc.json found
// from the folder: its lint rules, only or ignore, terms, heading case and exclude globs), by lint --fix's own fixDoc,
// and gives one WorkspaceEdit putting each changed doc's new text in place, laid out as format writes it, with a
// summary of the fixes by rule. An open doc is fixed from its text in the editor. A doc that would not validate fixed,
// one a rewrite would change a value of, or one over MAX_DOC_BYTES is left out and named. At most MAX_FIX_DOCS docs,
// BATCH at a time with a yield, so the server keeps answering. A source action "Fix all in folder" runs the command.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validate } from '@portable-doc/validate';
import { jsonFiles } from './check.js';
import { readConfig } from './config.js';
import { lintOptionsOf } from './commands/check.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { rootOf } from './lsp-report.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';
import { isRenderable, jsonText } from './shared.js';
import { shown } from './words.js';

export const FIX_ALL_IN_FOLDER = 'portable-doc.fixAllInFolder';
export const FOLDER_FIX_KIND = 'source.fixAllInFolder';
export const MAX_FIX_DOCS = 2000;
const BATCH = 50;
const TITLE = 'Fix all in folder';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The "Fix all in folder" source action for the doc `params` names, when a workspace folder holds it and params.context.only asks for its kind. */
export function folderFixActions(params, roots) {
  const uri = params.textDocument?.uri;
  const only = params.context?.only;
  if (only && !only.some((k) => FOLDER_FIX_KIND === k || FOLDER_FIX_KIND.startsWith(`${k}.`))) return [];
  if (!rootOf(roots, uri)) return [];
  return [{ title: TITLE, kind: FOLDER_FIX_KIND, command: { title: TITLE, command: FIX_ALL_IN_FOLDER, arguments: [uri] } }];
}

// A doc's text from disk, or null when it is over MAX_DOC_BYTES or cannot be read.
function readDoc(file) {
  try {
    return fs.statSync(file).size > MAX_DOC_BYTES ? null : fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// One doc fixed: { newText, fixes } when lint --fix would rewrite it, { left } when it is left out with why, else null.
function fixOne(text, lint) {
  if (text === null) return { left: 'over 32 MiB or not readable' };
  const parsed = parseText(text);
  // Bad JSON or not a doc: lint --fix writes nothing for it either.
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { doc } = parsed;
  const { fixes } = fixDoc(Array.isArray(doc) ? doc : doc.blocks, lint.ignore, lint.terms, lint.headingCase, false);
  if (!fixes.length) return null;
  if (lossyAt(parsed.body)) return { left: 'a rewrite would change a value' };
  if (!validate(doc).ok) return { left: 'it would not validate fixed' };
  return { newText: jsonText(doc), fixes };
}

/**
 * The command: for the workspace folder holding args[0] (a doc's uri), else the first one, resolves to
 * { edit, message, fixes, left }: the WorkspaceEdit (null when nothing changes), the summary, the fix count by rule
 * and the docs left out ({ file, why }); or { refused } with the reason. `textOf(uri)` is an open doc's text.
 */
export async function fixAllInFolder(args, roots, textOf) {
  const root = (Array.isArray(args) && rootOf(roots, args[0])) || roots[0];
  if (!root) return { refused: `${TITLE} needs a workspace folder` };
  let files;
  let lint;
  try {
    const config = readConfig(root);
    files = jsonFiles(root, config);
    lint = lintOptionsOf({}, config);
  } catch (error) {
    return { refused: String(error?.message ?? error) };
  }
  if (files.length > MAX_FIX_DOCS) return { refused: `${files.length} .json files under the workspace folder, more than ${MAX_FIX_DOCS}; run lint --fix --write on a smaller folder` };
  const changes = {};
  const byRule = {};
  const left = [];
  let count = 0;
  for (let i = 0; i < files.length; i++) {
    if (i > 0 && i % BATCH === 0) await tick();
    const uri = pathToFileURL(files[i]).href;
    const text = textOf(uri) ?? readDoc(files[i]);
    const fixed = fixOne(text, lint);
    if (fixed?.left) left.push({ file: shown(path.relative(root, files[i])), why: fixed.left });
    if (!fixed?.newText || fixed.newText === text) continue;
    for (const f of fixed.fixes) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
    count += fixed.fixes.length;
    const end = positionAt(lineStarts(text), text.length);
    changes[uri] = [{ range: { start: { line: 0, character: 0 }, end }, newText: fixed.newText }];
  }
  const docs = Object.keys(changes).length;
  const rules = Object.entries(byRule)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([rule, n]) => `${rule} ${n}`)
    .join(', ');
  const said = docs ? `${plural(count, 'fix', 'fixes')} in ${plural(docs, 'doc', 'docs')} (${rules})` : 'nothing lint --fix can fix';
  const out = left.length ? `; left out: ${left.map((l) => `${l.file} (${l.why})`).join(', ')}` : '';
  return { edit: docs ? { changes } : null, message: `${TITLE}: ${said}${out}`, fixes: byRule, left };
}
