// SPDX-License-Identifier: Apache-2.0
// The folder preview's health badges: per doc, how many problems each of `portable-doc check`'s
// checks finds (its own RUN, so the counts are check's), and how much of portable-doc.json's
// budget the doc uses. preview.js works them out in batches and lists them on the folder page.

import fs from 'node:fs';
import { budgetUse, peakOf } from './budget.js';
import { limitsFor } from './budget-paths.js';
import { RUN, lintOptionsOf } from './commands/check.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { readConfig } from './config.js';

/** At most this many docs get counts; the rest are listed without them. */
export const HEALTH_LIMIT = 5000;
/** Docs counted per turn of the event loop, so the page serves while the counts run. */
export const HEALTH_BATCH = 50;

/** check's options for the docs in `folder`: portable-doc.json's lint choices and budget, or the defaults when it is missing or broken. */
export function healthOptions(folder) {
  try {
    const config = readConfig(folder);
    return { ...lintOptionsOf({}, config), budget: config?.budget ? { budget: config.budget, dir: config.dir } : null };
  } catch {
    // A broken portable-doc.json: check names it; the preview counts with the defaults.
    return { ...lintOptionsOf({}, null), budget: null };
  }
}

/**
 * One doc's health: { large } for a file over MAX_DOC_BYTES, { unread } for one that is not a doc (`doc` null), else
 * { checks, total, use }: checks per check run { n, at, anchor }, `at` the first problem's path and `anchor` where its
 * badge opens the doc (`anchorAt(check, at)`); `use` the budget's highest percent used, null without a budget.
 */
export function healthOf(file, doc, options, anchorAt) {
  try {
    if (fs.statSync(file).size > MAX_DOC_BYTES) return { large: true, total: 0 };
  } catch {
    return { unread: true, total: 1 };
  }
  if (doc === null) return { unread: true, total: 1 };
  const checks = {};
  let total = 0;
  for (const check of ['validate', 'lint', 'links', ...(options.budget ? ['budget'] : [])]) {
    const found = RUN[check](file, doc, options);
    const at = found.length ? found[0].path ?? '' : null;
    checks[check] = { n: found.length, at, anchor: at === null ? '' : anchorAt(check, at, checks) };
    total += found.length;
  }
  let use = null;
  if (options.budget) {
    const got = budgetUse(doc, limitsFor(options.budget.budget, options.budget.dir, file));
    if (got) use = got.sections.reduce((top, part) => Math.max(top, peakOf(part)), peakOf(got));
  }
  return { checks, total, use };
}
