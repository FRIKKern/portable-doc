// SPDX-License-Identifier: Apache-2.0
// Size budget warnings for `portable-doc lsp`: with a portable-doc.json budget above the doc, a doc
// over docWords or docMinutes gets a Warning at its first line and each top-level section over
// sectionWords or sectionMinutes one at its heading, the folder overrides applied by the doc's path.
// Counted by budget.js's overBudget, the function check uses, so the numbers are check's. The
// config is read on each check, so an edit to it shows on the next one; the server checks open docs
// again when the editor reports it changed. A doc over MAX_DOC_BYTES is not counted.

import path from 'node:path';
import { overBudget } from './budget.js';
import { limitsFor } from './budget-paths.js';
import { CONFIG_FILE, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';

const WARNING = 2;

// The portable-doc.json above `file` when it sets a budget, else null (a bad one sets none).
const budgetConfig = (file) => {
  try {
    const config = file ? readConfig(path.dirname(file)) : null;
    return config?.budget ? config : null;
  } catch {
    return null;
  }
};

/**
 * The budget warnings of `doc`, parsed from `text`, at `file`: one per limit it is over, placed by
 * `place(pointer)` (the doc's own at '', the doc's start; a section's at its heading block). None without a budget.
 */
export function budgetDiagnostics(doc, text, file, place) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const config = budgetConfig(file);
  if (!config) return [];
  return overBudget(doc, limitsFor(config.budget, config.dir, file)).map((p) => ({ range: place(p.path), severity: WARNING, source: 'portable-doc', code: p.rule, message: p.message }));
}

/** Whether a workspace/didChangeWatchedFiles notification names a portable-doc.json, so open docs' budgets may have changed. */
export const configChanged = (params) => (params?.changes ?? []).some((c) => typeof c?.uri === 'string' && c.uri.endsWith(`/${CONFIG_FILE}`));
