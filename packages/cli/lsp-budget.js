// SPDX-License-Identifier: Apache-2.0
// Size budget warnings for `portable-doc lsp`: with a portable-doc.json budget above the doc, a doc
// over docWords or docMinutes gets a Warning at its first line and each top-level section over
// sectionWords or sectionMinutes one at its heading, the folder overrides applied by the doc's path.
// Counted by budget.js's overBudget, the function check uses, so the numbers are check's. The
// config is read on each check, so an edit to it shows on the next one; the server checks open docs
// again when the editor reports it changed. A doc over MAX_DOC_BYTES is not counted.

import path from 'node:path';
import { budgetUse, overBudget } from './budget.js';
import { limitsFor } from './budget-paths.js';
import { CONFIG_FILE, readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';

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
 * The budget problems ({ rule, path, message }) of `doc`, parsed from `text`, at `file`: one per limit it is over,
 * the doc's own at path '' and a section's at its heading block; the server makes each a Warning. None without a budget.
 */
export function budgetProblems(doc, text, file) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const config = budgetConfig(file);
  if (!config) return [];
  return overBudget(doc, limitsFor(config.budget, config.dir, file));
}

/** The whole percent of budget.docWords `doc`, parsed from `text`, at `file`, uses, rounded down; null when no docWords is set. */
export function budgetPercent(doc, text, file) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const config = budgetConfig(file);
  if (!config) return null;
  return budgetUse(doc, limitsFor(config.budget, config.dir, file))?.words ?? null;
}

/** Whether a workspace/didChangeWatchedFiles notification names a portable-doc.json, so open docs' budgets may have changed. */
export const configChanged = (params) => (params?.changes ?? []).some((c) => typeof c?.uri === 'string' && c.uri.endsWith(`/${CONFIG_FILE}`));
