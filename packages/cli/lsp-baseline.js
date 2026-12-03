// SPDX-License-Identifier: Apache-2.0
// check's baseline in `portable-doc lsp`: a problem recorded in the baseline check --baseline reads (portable-doc.json's
// "baseline", or the server's --baseline file) is published as a Hint marked "(baseline)", so the editor shows what CI
// fails on. Matched by check's own reader and --gitlab fingerprint, the doc's path taken from the folder of
// portable-doc.json (from the server's folder with --baseline), as check run there gives it. The file is read again
// when its size or time changes, and only under BASELINE_MAX; the baseline file itself is not checked as a doc.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBaseline } from './check-baseline.js';
import { fingerprints } from './check-gitlab.js';
import { readConfig } from './config.js';

/** The most bytes of a baseline file the server reads; a bigger one hides nothing. */
export const BASELINE_MAX = 5 * 1024 * 1024;
const HINT = 4;

/**
 * The baselines a server holds: `flag` is the --baseline file (resolved), or undefined to take portable-doc.json's.
 * hold(found, file) marks found problems ({ check, rule, path, severity, message }) in the doc's baseline;
 * isBaseline(file) says whether a file is a baseline in use; changed(params) forgets each one a
 * didChangeWatchedFiles notification names and says whether there was one.
 */
export function baselines(flag) {
  const cache = new Map(); // a baseline file: { key, prints }, prints null for one that cannot be read
  const prints = (file) => {
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      cache.set(file, { key: null, prints: null });
      return null;
    }
    const key = `${stat.size}:${stat.mtimeMs}`;
    if (cache.get(file)?.key === key) return cache.get(file).prints;
    const read = !stat.isFile() || stat.size >= BASELINE_MAX ? { error: true } : readBaseline(file);
    const set = read.error ? null : new Set(read.entries.map((e) => e.fingerprint));
    cache.set(file, { key, prints: set });
    return set;
  };
  // The baseline for `file`: { at, folder } (`at` the baseline file, `folder` the one paths are taken from), or null.
  const baselineOf = (file) => {
    if (flag !== undefined) return { at: flag, folder: process.cwd() };
    try {
      const config = file ? readConfig(path.dirname(file)) : null;
      return config?.baseline ? { at: path.join(config.dir, config.baseline), folder: config.dir } : null;
    } catch {
      return null;
    }
  };
  return {
    hold(found, file) {
      const where = baselineOf(file);
      const known = where && prints(where.at);
      if (!known?.size) return found;
      const name = path.relative(where.folder, file);
      const own = fingerprints(found.map((p) => ({ file: name, check: p.check, rule: p.rule, path: p.path })), new Map());
      return found.map((p, i) => (known.has(own[i]) ? { ...p, severity: HINT, message: `${p.message} (baseline)` } : p));
    },
    isBaseline: (file) => {
      const at = file ? baselineOf(file)?.at : undefined;
      return at !== undefined && path.resolve(at) === path.resolve(file);
    },
    changed(params) {
      const files = (params?.changes ?? []).flatMap((c) => {
        try {
          return typeof c?.uri === 'string' && c.uri.startsWith('file:') ? [fileURLToPath(c.uri)] : [];
        } catch {
          return [];
        }
      });
      const named = files.filter((f) => cache.has(f));
      for (const f of named) cache.delete(f);
      return named.length > 0;
    },
  };
}
