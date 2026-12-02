// SPDX-License-Identifier: Apache-2.0
// The size budget in `portable-doc lsp`: with a budget in the portable-doc.json above a doc, a
// Warning (code budget) at the doc's first line for a doc over docWords or docMinutes, and at the
// heading of each top-level section over sectionWords or sectionMinutes, folder overrides applied
// by the doc's path. Counted by budget.js's overBudget, as check counts them. No budget, a bad
// config or a doc over MAX_DOC_BYTES: none. The config is read on each change, so an edit to it
// shows at the next check (the server re-checks open docs when the editor reports it changed).

import path from 'node:path';
import { limitsFor, overBudget } from './budget.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { readConfig } from './config.js';

const WARNING = 2;

/** The budget limits for `file` from the portable-doc.json above it, or null when it sets none or cannot be read. */
export function budgetLimits(file) {
  if (!file) return null;
  let config;
  try {
    config = readConfig(path.dirname(file));
  } catch {
    return null;
  }
  return config?.budget ? limitsFor(config.budget, config.dir, file) : null;
}

/**
 * The budget Warnings of a parsed doc (`text` its source): `place(pointer)` gives a block's range,
 * the empty pointer the doc's first line.
 */
export function budgetDiagnostics(text, doc, file, place) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const limits = budgetLimits(file);
  if (!limits) return [];
  return overBudget(doc, limits).map((p) => ({ range: place(p.path), severity: WARNING, source: 'portable-doc', code: 'budget', message: p.message }));
}

/** Whether a workspace/didChangeWatchedFiles notification names a portable-doc.json. */
export const configChanged = (params) => (params?.changes ?? []).some((c) => typeof c?.uri === 'string' && /(^|\/)portable-doc\.json$/i.test(c.uri));
