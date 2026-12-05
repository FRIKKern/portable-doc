// SPDX-License-Identifier: Apache-2.0
// check --cache's file, used by `portable-doc lsp`'s workspace diagnostics (lsp-workspace.js): a workspace folder
// that has one (.portable-doc-cache.json beside portable-doc.json, else in the folder) gets the validate, lint and
// budget problems it holds for each doc whose bytes and settings are unchanged, without checking that doc again.
// A doc checked is kept in it, and the file is written at most once a minute and on shutdown, so the next
// check --cache run gains too. Read and written by check's own cache (check-cache.js), under check's names (the
// doc's path from the cache's folder) and settings; one from another version is ignored. Only a doc whose
// portable-doc.json is the folder's own uses it, as check reads one config for the whole folder. Links are never
// taken from it (lsp looks up #anchors too), nor written, so check's links entries stay as it left them.

import path from 'node:path';
import { CACHE_FILE, cachePath, openCache, settingsOf } from './check-cache.js';
import { lintOptionsOf } from './commands/check.js';
import { findConfig, readConfig } from './config.js';
import { existsInside, realPath } from './inside-folder.js';
import { shown } from './words.js';

export const SAVE_EVERY = 60_000;
const quiet = { stderr: () => {} };

/** The cache of workspace folder `root`, or null when it has none (or a portable-doc.json that cannot be read). */
function opened(root) {
  try {
    const config = readConfig(root);
    const file = config ? cachePath({}, config) : path.join(root, CACHE_FILE);
    // Only a cache file that is itself in its folder (not a symlink out), as check --cache reads it.
    const dir = realPath(path.dirname(path.resolve(file)));
    if (dir === null || !existsInside(dir, path.join(dir, path.basename(file)))) return null;
    const settings = settingsOf(config, lintOptionsOf({}, config));
    return { file, dir, config: config?.file ?? null, budget: Boolean(config?.budget), cache: openCache(file, settings, [], false, quiet), dirty: false };
  } catch {
    return null;
  }
}

/** Each workspace folder's check cache, opened when first asked for. */
export function checkCaches() {
  let held = new Map();
  let last = 0;
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = null;
    for (const c of held.values()) {
      if (!c?.dirty) continue;
      c.dirty = false;
      last = Date.now();
      c.cache.write();
    }
  };
  const at = (root) => {
    if (!held.has(root)) held.set(root, opened(root));
    return held.get(root);
  };
  return {
    /**
     * For diagnostics() in lsp-core.js: `(check, run)` giving `file`'s cached problems for that check while its
     * `text` is the one they were found in, else run() kept in the cache; undefined when `root` has no cache for it.
     */
    problems(root, file, text) {
      const c = at(root);
      if (!c) return undefined;
      let name;
      try {
        if ((findConfig(path.dirname(file)) ?? null) !== c.config) return undefined;
        const real = realPath(file);
        if (real === null) return undefined;
        name = shown(path.relative(c.dir, real));
      } catch {
        return undefined;
      }
      const d = { file, name, text: text.replace(/^\uFEFF/, '') };
      return (check, run) => {
        if (check === 'budget' && !c.budget) return run();
        return c.cache.problems(d, check, () => ((c.dirty = true), run()));
      };
    },
    /** After a pass: write what changed now when a minute has gone since the last write, else once it has. */
    settle() {
      if (timer || ![...held.values()].some((c) => c?.dirty)) return;
      const wait = last + SAVE_EVERY - Date.now();
      if (wait <= 0) return save();
      timer = setTimeout(save, wait);
      timer.unref?.();
    },
    /** Write what changed now (on shutdown). */
    save,
    /** A portable-doc.json or the cache changed on disk: each cache is read again, unsaved entries dropped. */
    forget() {
      clearTimeout(timer);
      timer = null;
      held = new Map();
    },
  };
}
