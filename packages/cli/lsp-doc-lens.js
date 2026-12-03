// SPDX-License-Identifier: Apache-2.0
// The doc lens for `portable-doc lsp`: on the first line of each open doc, its words and reading time, counted by
// doc-stats.js's stats as the section lenses (lsp-lens.js) count theirs, its current problems (the Errors and
// Warnings last published for it; a Hint a baseline holds is not one) and, when portable-doc.json sets
// budget.docWords, the percent of it used: "230 words · 1 min · 2 problems · 115% of budget". The server asks the
// editor to refresh lenses each time it publishes diagnostics, so it follows the typing. Clicking it runs Show folder
// health when a workspace folder holds the doc, else nothing. A doc over MAX_DOC_BYTES gets none.

import { stats } from './doc-stats.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { budgetPercent } from './lsp-budget.js';
import { lensTitle } from './lsp-lens.js';
import { SHOW_REPORT, reportLenses } from './lsp-report.js';
import { parseText } from './lsp-text.js';

const ERROR = 1;
const WARNING = 2;

/** "no problems", "1 problem" or "N problems". */
export const problemsTitle = (n) => (n === 0 ? 'no problems' : `${n} ${n === 1 ? 'problem' : 'problems'}`);

/**
 * The lens at line 0 of the doc `text` at `uri` (`file` its path, or null), counting `diagnostics` (the list last
 * published for it), under the workspace folders `roots`; none for bad JSON, a file that is not a doc or one too big.
 */
export function docLens(text, uri, file, diagnostics, roots) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const problems = (diagnostics ?? []).filter((d) => d.severity === ERROR || d.severity === WARNING).length;
  const percent = budgetPercent(parsed.doc, text, file);
  const title = [lensTitle(stats(parsed.doc)), problemsTitle(problems), ...(percent === null ? [] : [`${percent}% of budget`])].join(' · ');
  const top = { line: 0, character: 0 };
  const command = reportLenses(uri, roots).length > 0 ? { title, command: SHOW_REPORT, arguments: [uri] } : { title, command: '' };
  return [{ range: { start: top, end: top }, command }];
}
