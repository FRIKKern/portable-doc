// SPDX-License-Identifier: Apache-2.0
// The stats tool's budget: how much of a size budget (portable-doc.json's budget keys) the doc and
// each top-level section use, in the percents portable-doc stats shows, and the paths check fails.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { budgetUse, budgetWrong, overBudget } from '../cli/budget.js';

/**
 * `doc`'s use of `budget` ({ docWords?, docMinutes?, sectionWords?, sectionMinutes? }), checked as
 * portable-doc.json's budget is: { budget: { words, minutes }, over: [path], sections: Map(path → { words, minutes }) },
 * percents rounded down as stats shows them, null where a limit is unset; over the paths check
 * fails ('' the whole doc, then each section's in order). A wrong budget is InvalidParams.
 */
export function budgetOf(doc, budget) {
  const wrong = budgetWrong(budget);
  if (wrong) throw new McpError(ErrorCode.InvalidParams, wrong);
  const use = budgetUse(doc, budget) ?? { words: null, minutes: null, sections: [] };
  const sections = new Map(use.sections.map((s) => [s.path, { words: s.words, minutes: s.minutes }]));
  const over = [...new Set(overBudget(doc, budget).map((p) => p.path))];
  return { budget: { words: use.words, minutes: use.minutes }, over, sections };
}
