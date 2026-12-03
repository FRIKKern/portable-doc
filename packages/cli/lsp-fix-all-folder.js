// SPDX-License-Identifier: Apache-2.0
// Fix all in folder, for `portable-doc lsp`: the command portable-doc.fixAllInFolder (and a source action on each
// doc under a workspace folder that runs it) works out, for every doc under that folder, the doc lint --fix would
// write, with lint --fix's own fixDoc (lint-fix.js) and each doc's portable-doc.json rules, severities and skips.
// It writes no file: it returns one WorkspaceEdit that replaces each changed doc's text, laid out as format writes it
// (with --canonical when portable-doc.json asks), and a message counting the fixes by rule. A doc that would not
// validate after its fixes is left out and named; so is one open with unsaved changes. portable-doc.json's exclude
// globs leave docs out. At most MAX_FIX_DOCS docs, each at most MAX_DOC_BYTES, BATCH at a time with a yield between.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validate } from '@portable-doc/validate';
import { canonical } from './canonical.js';
import { jsonFiles } from './check.js';
import { CACHE_FILE } from './check-cache.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { readConfig } from './config.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { MAX_FIX_DOCS, rootOf } from './lsp-fix-links-folder.js';
import { canonicalFor } from './lsp-format.js';
import { lineStarts, positionAt } from './lsp-text.js';
import { isRenderable, parseDoc, readUtf8 } from './shared.js';
import { shown } from './words.js';

export const FIX_ALL_FOLDER = 'portable-doc.fixAllInFolder';
export const FIX_ALL_TITLE = 'Fix all in folder';
const BATCH = 50;

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** The source action for `params` (a codeAction request's) on a doc under a workspace folder, when its kind is asked for. */
export function folderFixActions(params, roots) {
  const only = params.context?.only;
  if (only && !only.some((k) => k === 'source')) return [];
  const uri = params.textDocument?.uri;
  if (!rootOf(roots, uri)) return [];
  return [{ title: FIX_ALL_TITLE, kind: 'source', command: { title: FIX_ALL_TITLE, command: FIX_ALL_FOLDER, arguments: [uri] } }];
}

/**
 * The command: for the workspace folder holding args[0] (a doc's uri), else the first one, resolves to
 * { edit, byRule, left, message }: `edit` a WorkspaceEdit ({ changes }) with one whole-text edit per changed doc,
 * `byRule` the fixes made per rule, `left` the docs left as they are ({ file, why }); or to { refused } with the
 * reason. `optionsOf(file)` is a doc's lint choices ({ ignore, terms, headingCase }) as lint reads them;
 * `textOf(uri)` is an open doc's text in the editor, undefined when it is not open.
 */
export async function fixAllInFolder(args, roots, optionsOf, textOf) {
  const root = (Array.isArray(args) && rootOf(roots, args[0])) || roots[0];
  if (!root) return { refused: `${FIX_ALL_TITLE} needs a workspace folder` };
  let files;
  try {
    files = jsonFiles(root, readConfig(root)).filter((f) => path.basename(f) !== CACHE_FILE);
  } catch (error) {
    return { refused: String(error?.message ?? error) };
  }
  if (files.length > MAX_FIX_DOCS) return { refused: `${files.length} docs is more than ${FIX_ALL_TITLE} reads (${MAX_FIX_DOCS}); give a smaller folder` };
  const name = (file) => shown(path.relative(root, file).split(path.sep).join('/'));
  const changes = {};
  const byRule = {};
  const left = [];
  const leave = (file, why) => left.push({ file: name(file), why });
  for (let i = 0; i < files.length; i++) {
    if (i && i % BATCH === 0) await tick();
    const file = files[i];
    let text;
    try {
      if (fs.statSync(file).size > MAX_DOC_BYTES) {
        leave(file, 'over 32 MiB, not read');
        continue;
      }
      text = readUtf8(file);
    } catch {
      continue;
    }
    // JSON that does not parse, or not a doc (a package.json, a data file), is not lint --fix's; nor is one
    // a rewrite would change, which lint --fix refuses as format does.
    const { doc } = parseDoc(file, text);
    if (!isRenderable(doc)) continue;
    if (lossyAt(text)) {
      leave(file, 'a rewrite would change a value, left as it is');
      continue;
    }
    const options = optionsOf(file);
    let fixes;
    try {
      ({ fixes } = fixDoc(Array.isArray(doc) ? doc : doc.blocks, options.ignore, options.terms, options.headingCase));
    } catch (error) {
      leave(file, `cannot be fixed: ${shown(String(error?.message ?? error))}`);
      continue;
    }
    if (!fixes.length) continue;
    if (!validate(doc).ok) {
      leave(file, 'would not validate after its fixes, left as it is');
      continue;
    }
    const uri = pathToFileURL(file).href;
    const open = textOf(uri);
    if (open !== undefined && open !== text) {
      leave(file, 'unsaved changes, left as it is');
      continue;
    }
    const newText = laidWith(canonicalFor(file) ? canonical(doc) : doc, '  ');
    if (newText === text) continue;
    changes[uri] = [{ range: { start: { line: 0, character: 0 }, end: positionAt(lineStarts(text), text.length) }, newText }];
    for (const f of fixes) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
  }
  const docs = Object.keys(changes).length;
  const total = Object.values(byRule).reduce((a, b) => a + b, 0);
  const rules = Object.entries(byRule).sort(([a], [b]) => (a < b ? -1 : 1));
  const head = `${total} lint ${total === 1 ? 'fix' : 'fixes'} in ${docs} ${docs === 1 ? 'doc' : 'docs'}${rules.length ? `: ${rules.map(([r, n]) => `${r} ${n}`).join(', ')}` : ''}`;
  return { edit: { changes }, byRule: Object.fromEntries(rules), left, message: [head, ...left.map((l) => `${l.file}: ${l.why}`)].join('\n') };
}
