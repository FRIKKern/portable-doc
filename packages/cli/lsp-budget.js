// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp's size budget: with a budget in the portable-doc.json above a doc, a Warning at the
// doc's first line when the doc is over docWords or docMinutes, and at the heading of each top-level
// section over sectionWords or sectionMinutes, folder overrides applied by the doc's path. Counted by
// budget.js's overBudget, the function check uses, so the numbers match check's. The config is read
// on every check, so an edit to it counts as soon as the server re-checks the open docs (configChanged).

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { limitsFor, overBudget } from './budget.js';
import { CONFIG_FILE, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';

const WARNING = 2;

// The portable-doc.json above `file` when it sets a budget, else null (none for a bad one).
const budgetConfig = (file) => {
  try {
    const config = file ? readConfig(path.dirname(file)) : null;
    return config?.budget ? config : null;
  } catch {
    return null;
  }
};

/**
 * The budget warnings for `doc` (parsed from `text`, at `file`): `place(pointer)` gives a pointer's
 * range. None without a budget, and none for a doc over the size limit, which is not counted.
 */
export function budgetDiagnostics(doc, text, file, place) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const config = budgetConfig(file);
  if (!config) return [];
  return overBudget(doc, limitsFor(config.budget, config.dir, file)).map((p) => ({ range: place(p.path), severity: WARNING, source: 'portable-doc', code: p.rule, message: p.message }));
}

/** Whether a workspace/didChangeWatchedFiles notification names a portable-doc.json, so every open doc is checked again. */
export function configChanged(params) {
  return (params?.changes ?? []).some((c) => {
    try {
      return typeof c?.uri === 'string' && c.uri.startsWith('file:') && path.basename(fileURLToPath(c.uri)) === CONFIG_FILE;
    } catch {
      return false;
    }
  });
}
