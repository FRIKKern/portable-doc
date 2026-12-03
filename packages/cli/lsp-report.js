// SPDX-License-Identifier: Apache-2.0
// Show folder health for `portable-doc lsp`: the workspace/executeCommand portable-doc.showReport writes
// report's HTML page of the workspace folder (its docs as check picks them, portable-doc.json's lint
// choices and severities as report reads them) to a file in the OS temp folder, never in the workspace, and
// answers { uri } for the editor to open; each call rewrites the same file. A "Folder health" lens at the
// top of an open doc runs it. At most MAX_DOCS docs, as report; a doc over MAX_DOC_BYTES is listed unread.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { readConfig } from './config.js';
import { lintOptionsOf } from './commands/check.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { MAX_DOCS, reportData, reportPage } from './commands/report.js';
import { isRenderable, parseDoc, readUtf8, readWords } from './shared.js';
import { shown } from './words.js';
import { parseText } from './lsp-text.js';

export const SHOW_REPORT = 'portable-doc.showReport';

const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};

/** The report file for workspace folder `root`: one name per folder in the temp folder, so a second call rewrites it. */
export const reportFile = (root) => path.join(os.tmpdir(), `portable-doc-report-${crypto.createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 16)}.html`);

/** The "Folder health" lens on the first line of `text` when it is a doc and a workspace folder is open; else none. */
export function healthLens(text, uri, roots) {
  if (!roots.length) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const at = { line: 0, character: 0 };
  return [{ range: { start: at, end: at }, command: { title: 'Folder health', command: SHOW_REPORT, arguments: [uri] } }];
}

/**
 * Write the report page of the workspace folder holding the doc named in `args` (its first, a file: URI), else of
 * the first folder: { uri } of the page, or { refused } with the reason the editor shows.
 */
export async function showReport(roots, args) {
  const doc = fileOf(Array.isArray(args) ? args[0] : undefined);
  const root = (doc && roots.find((r) => under(r, doc))) ?? roots[0];
  if (!root) return { refused: 'Folder health needs a workspace folder; open a folder first' };
  const out = reportFile(root);
  if (under(root, out)) return { refused: 'the temp folder is inside the workspace, so Folder health would write into it' };
  let config;
  try {
    config = readConfig(root);
  } catch (error) {
    return { refused: error.message };
  }
  const files = jsonFiles(root, config);
  if (files.length > MAX_DOCS) return { refused: `${files.length} docs is more than one report reads (${MAX_DOCS}); open a smaller folder` };
  const docs = [];
  const unread = [];
  for (const [i, file] of files.entries()) {
    // A yield now and then, so the server answers other requests while a big folder is read.
    if (i % 100 === 99) await new Promise((resolve) => setImmediate(resolve));
    const name = shown(path.relative(root, file));
    let input;
    try {
      if (fs.statSync(file).size > MAX_DOC_BYTES) input = { name, failure: { kind: 'read', message: 'over 32 MiB, not read' } };
      else input = parseDoc(name, readUtf8(file).replace(/^﻿/, ''));
    } catch (error) {
      input = { name, failure: { kind: 'read', message: readWords(error) } };
    }
    if (input.failure) unread.push(input);
    else docs.push({ file, name, doc: input.doc });
  }
  const page = reportPage(reportData(docs, unread, lintOptionsOf({}, config), config));
  // Written beside the page and renamed onto it: the rename replaces whatever sits at that name, never writes through it.
  const temp = `${out}.${process.pid}-${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temp, page, { flag: 'wx' });
    fs.renameSync(temp, out);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    return { refused: `cannot write the report page: ${error.message}` };
  }
  return { uri: pathToFileURL(out).href };
}
