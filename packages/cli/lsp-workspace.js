// SPDX-License-Identifier: Apache-2.0
// Diagnostics for every doc under the workspace folder, open or not, for `portable-doc lsp`. A client that pulls
// gets workspace/diagnostic: one report per doc, `unchanged` when its resultId is the one the client holds. A client
// that does not pull gets publishDiagnostics for every doc after initialized and again for each file changed on disk
// (workspace/didChangeWatchedFiles). Each doc is checked by the open-doc path's own check, from its text on disk;
// a doc open in the editor is left to that path, which has its live text. portable-doc.json's exclude globs leave
// docs out. At most MAX_WORKSPACE_DOCS docs are read, each at most MAX_DOC_BYTES, BATCH at a time with a yield
// between batches so other requests are answered meanwhile; a folder over the limit gets one message instead.
// A folder with check --cache's file takes each unchanged doc's problems from it and keeps those it checks there
// (lsp-cache.js); the file itself is no doc.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { CACHE_FILE } from './check-cache.js';
import { checkCaches } from './lsp-cache.js';
import { MAX_DOC_BYTES } from './commands/rename.js';

export const MAX_WORKSPACE_DOCS = 5000;
export const BATCH = 50;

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
const configAt = (root) => {
  try {
    return readConfig(root);
  } catch {
    return null;
  }
};

/**
 * The workspace side of the server. `check(text, file, problems)` is the open-doc path's diagnostics, with
 * diagnostics()'s `problems` from the check cache; `isOpen(uri)` whether
 * the editor holds the doc; `publish(uri, list)` and `message(text)` send to the client.
 */
export function workspaceDiagnostics({ check, isOpen, publish, message }) {
  let roots = [];
  let push = false;
  let warned = false;
  // Each doc's last report by uri, with the size and time it was read at, so an untouched file is not read again.
  let cache = new Map();
  const pushed = new Map();
  const stored = checkCaches();
  const isCache = (file) => path.basename(file) === CACHE_FILE;

  const inWorkspace = (file) => {
    if (!file || !/\.json$/i.test(file) || path.basename(file) === CONFIG_FILE || isCache(file)) return false;
    const root = roots.find((r) => under(r, file));
    if (!root) return false;
    try {
      return !excluder(configAt(root))(file);
    } catch {
      return true; // a deleted file's folder cannot be resolved; it is still the workspace's
    }
  };
  const list = () => {
    const files = new Set();
    for (const root of roots) {
      try {
        for (const f of jsonFiles(root, configAt(root))) if (!isCache(f)) files.add(path.resolve(f));
      } catch {
        // a root that cannot be walked has no docs
      }
    }
    if (files.size <= MAX_WORKSPACE_DOCS) return [...files];
    if (!warned) message(`${files.size} .json files under the workspace, more than ${MAX_WORKSPACE_DOCS}; only open docs get diagnostics`);
    warned = true;
    return [];
  };
  const report = (file) => {
    const uri = pathToFileURL(file).href;
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      cache.delete(uri);
      return { uri, resultId: 'gone', items: [] };
    }
    const held = cache.get(uri);
    if (held && held.size === stat.size && held.mtimeMs === stat.mtimeMs) return held;
    let items = [];
    if (stat.size <= MAX_DOC_BYTES) {
      try {
        const text = fs.readFileSync(file, 'utf8');
        const root = roots.find((r) => under(r, file));
        items = check(text, file, root && stored.problems(root, file, text));
      } catch {
        items = [];
      }
    }
    const resultId = crypto.createHash('sha1').update(JSON.stringify(items)).digest('hex').slice(0, 16);
    const out = { uri, resultId, items, size: stat.size, mtimeMs: stat.mtimeMs };
    cache.set(uri, out);
    return out;
  };
  // Each file's report, BATCH at a time with a yield between; an open doc's is empty, its diagnostics being live.
  const reports = async (files) => {
    const out = [];
    for (let i = 0; i < files.length; i += BATCH) {
      if (i) await tick();
      for (const file of files.slice(i, i + BATCH)) {
        const uri = pathToFileURL(file).href;
        out.push(isOpen(uri) ? { uri, resultId: 'open', items: [] } : report(file));
      }
    }
    stored.settle();
    return out;
  };
  const publishAll = async (files) => {
    for (const r of await reports(files)) {
      if (isOpen(r.uri) || pushed.get(r.uri) === r.resultId || (!pushed.has(r.uri) && !r.items.length)) continue;
      pushed.set(r.uri, r.resultId);
      publish(r.uri, r.items);
    }
  };

  return {
    /** The client's workspace folders and whether it pulls workspace diagnostics (it names both pull capabilities); one that pulls is never pushed to. */
    start(folders, capabilities) {
      roots = folders;
      push = capabilities?.textDocument?.diagnostic === undefined || capabilities?.workspace?.diagnostics === undefined;
    },
    /** After initialized: a client that does not pull gets every doc's diagnostics. */
    initialized: () => (push ? publishAll(list()) : Promise.resolve()),
    /** workspace/diagnostic: a full report per doc, or unchanged for one whose resultId the client sent. */
    async pull(params) {
      const held = new Map((params?.previousResultIds ?? []).map((p) => [p?.uri, p?.value]));
      const items = (await reports(list())).map((r) =>
        held.get(r.uri) === r.resultId ? { kind: 'unchanged', uri: r.uri, resultId: r.resultId, version: null } : { kind: 'full', uri: r.uri, resultId: r.resultId, version: null, items: r.items },
      );
      return { items };
    },
    /** textDocument/diagnostic: an open doc's are pushed live, so it gets none here; another doc its report from disk. */
    document(uri) {
      const file = fileOf(uri);
      const items = isOpen(uri) || !inWorkspace(file) ? [] : report(file).items;
      stored.settle();
      return { kind: 'full', items };
    },
    /** Files changed on disk: every report is read again, as a link or budget may have changed with them; a pushed-to client gets the changed docs, or every doc when one came or went. */
    changed(params) {
      cache = new Map();
      const changes = (params?.changes ?? []).map((c) => ({ file: fileOf(c?.uri), type: c?.type }));
      // A changed portable-doc.json may move the settings, and check may have written the cache: it is read again.
      if (changes.some((c) => path.basename(c.file ?? '') === CONFIG_FILE || isCache(c.file ?? ''))) stored.forget();
      if (!push) return Promise.resolve();
      if (changes.some((c) => c.type !== 2 || path.basename(c.file ?? '') === CONFIG_FILE)) {
        for (const c of changes) {
          const uri = c.file && pathToFileURL(c.file).href;
          if (c.type === 3 && pushed.delete(uri)) publish(uri, []);
        }
        return publishAll(list());
      }
      return publishAll(changes.map((c) => c.file).filter(inWorkspace));
    },
    /** Shutdown: what the check cache gained is written now. */
    save: () => stored.save(),
    /** A doc closed in the editor: a pushed-to client gets its diagnostics from disk again. */
    closed(uri) {
      pushed.delete(uri);
      const file = fileOf(uri);
      return push && inWorkspace(file) ? publishAll([file]) : Promise.resolve();
    },
  };
}
