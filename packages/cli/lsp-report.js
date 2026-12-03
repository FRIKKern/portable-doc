// SPDX-License-Identifier: Apache-2.0
// Show folder health for `portable-doc lsp`: the command portable-doc.showReport writes report's page for a workspace
// folder into a folder of its own under the OS temp folder, never into the workspace, and returns { uri } of the page
// for the editor to open; a second call rewrites the same file. The docs are the ones report picks under the folder,
// with the portable-doc.json found from it (lint choices, exclude globs, budget, baseline), read and written by report's
// own baselineFor, reportData and reportPage. The baseline's doc paths are taken as the server's own diagnostics take
// them (lsp-baseline.js): from portable-doc.json's folder, or from the server's folder with --baseline.
// At most MAX_DOCS docs; one over MAX_DOC_BYTES is a row that could not be read.
// A lens "Folder health" at the top of each open doc under a workspace folder runs the command for that folder.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { readConfig } from './config.js';
import { lintOptionsOf } from './commands/check.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { MAX_DOCS, baselineFor, reportData, reportPage } from './commands/report.js';
import { load, sameFile } from './shared.js';
import { shown } from './words.js';

export const SHOW_REPORT = 'portable-doc.showReport';
export const REPORT_LENS = 'Folder health';
const BATCH = 50;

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
/** The workspace folder in `roots` holding the doc `uri`, or null. */
export const rootOf = (roots, uri) => {
  const file = fileOf(uri);
  return file === null ? null : (roots.find((r) => under(r, file)) ?? null);
};

/** The Folder health lens at the top of the doc `uri`, when a workspace folder holds it; else none. */
export function reportLenses(uri, roots) {
  if (!rootOf(roots, uri)) return [];
  const top = { line: 0, character: 0 };
  return [{ range: { start: top, end: top }, command: { title: REPORT_LENS, command: SHOW_REPORT, arguments: [uri] } }];
}

/**
 * The command's side: run(args, roots) writes the page for the workspace folder holding args[0] (a doc's uri), else
 * the first one, and resolves to { uri }, or { refused } with the reason. Each folder's page keeps its path for the
 * server's life, in one folder made under the OS temp folder on the first call. `flag` is the server's --baseline
 * file (resolved), or undefined to take portable-doc.json's.
 */
export function folderHealth(flag) {
  let dir = null;
  return {
    async run(args, roots) {
      const root = (Array.isArray(args) && rootOf(roots, args[0])) || roots[0];
      if (!root) return { refused: 'Folder health needs a workspace folder' };
      const tmp = os.tmpdir();
      if (roots.some((r) => r === tmp || under(r, tmp))) return { refused: 'the temp folder is inside the workspace; Folder health writes nothing there' };
      let config;
      let files;
      try {
        config = readConfig(root);
        files = jsonFiles(root, config);
      } catch (error) {
        return { refused: String(error?.message ?? error) };
      }
      const baseline = baselineFor(flag, config);
      if (baseline?.error) return { refused: baseline.error };
      // A baseline kept in the folder is not a doc, as for report.
      if (baseline) files = files.filter((f) => !sameFile(f, baseline.file));
      if (files.length > MAX_DOCS) return { refused: `${files.length} docs is more than one report reads (${MAX_DOCS}); give a smaller folder` };
      const folder = flag !== undefined ? process.cwd() : (config?.dir ?? root);
      const docs = [];
      const unread = [];
      for (const [i, file] of files.entries()) {
        if (i && i % BATCH === 0) await tick();
        const name = shown(path.relative(root, file));
        let input;
        try {
          input = fs.statSync(file).size > MAX_DOC_BYTES ? { failure: { kind: 'read', message: 'over 32 MiB, not read' } } : await load(file, {});
        } catch (error) {
          input = { failure: { kind: 'read', message: String(error?.message ?? error) } };
        }
        if (input.failure) unread.push({ name, failure: input.failure });
        else docs.push({ file, name, doc: input.doc });
      }
      const held = baseline && { entries: baseline.entries, show: false, folder };
      const page = reportPage(reportData(docs, unread, lintOptionsOf({}, config), config, held));
      if (dir === null || !fs.existsSync(dir)) dir = fs.mkdtempSync(path.join(tmp, 'portable-doc-health-'));
      const out = path.join(dir, `${crypto.createHash('sha256').update(root).digest('hex').slice(0, 16)}.html`);
      fs.writeFileSync(out, page);
      return { uri: pathToFileURL(out).href };
    },
  };
}
