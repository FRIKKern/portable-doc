// SPDX-License-Identifier: Apache-2.0
// How `portable-doc lsp` paces and caps a doc's diagnostics, from portable-doc.json's lsp key:
// debounceMs, how long after the last change a typed doc is checked (300 by default, 0 for at once), and
// maxProblems, the most diagnostics published for one doc (500 by default). Past the cap the most severe
// are kept, after one Information at the top giving the total. lsp-core.js's scheduler applies both.

import path from 'node:path';
import { readConfig } from './config.js';
import { described } from './lsp-explain.js';

export const DEBOUNCE_MS = 300;
export const MAX_PROBLEMS = 500;
const INFORMATION = 3;

/** The lsp settings of the portable-doc.json above `file`: { debounceMs, maxProblems }, the defaults for none or a bad one. */
export function lspLimits(file) {
  let lsp;
  try {
    lsp = (file ? readConfig(path.dirname(file)) : null)?.lsp;
  } catch {
    lsp = undefined;
  }
  return { debounceMs: lsp?.debounceMs ?? DEBOUNCE_MS, maxProblems: lsp?.maxProblems ?? MAX_PROBLEMS };
}

/**
 * `list` as published under a cap of `max`: all of it when it fits; else one Information at the doc's
 * first character naming the total, then the `max` most severe, in their order otherwise.
 */
export function capped(list, max) {
  if (list.length <= max) return list;
  const kept = list
    .map((d, i) => ({ d, i }))
    .sort((a, b) => (a.d.severity ?? 4) - (b.d.severity ?? 4) || a.i - b.i)
    .slice(0, max)
    .sort((a, b) => a.i - b.i)
    .map((k) => k.d);
  const start = { line: 0, character: 0 };
  const summary = {
    range: { start, end: start },
    severity: INFORMATION,
    source: 'portable-doc',
    code: 'max-problems',
    message: `${list.length} problems; the ${max} most severe are shown. Raise lsp.maxProblems in portable-doc.json to see more.`,
  };
  return [...described([summary]), ...kept];
}
