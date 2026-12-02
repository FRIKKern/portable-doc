// SPDX-License-Identifier: Apache-2.0
// The stats tool's budget: how much of a size budget (portable-doc.json's keys) the doc and each
// top-level section use, in percents as portable-doc stats shows them, and the paths over it as
// check finds them. Both come from the CLI's budget.js, so the tool counts what check counts.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { budgetUse, budgetWrong, overBudget } from '../cli/budget.js';

/** What is wrong with a budget argument, as InvalidParams naming the keys, or nothing. */
export function checkBudget(budget) {
  const wrong = budgetWrong(budget);
  if (wrong) throw new McpError(ErrorCode.InvalidParams, wrong);
}

/**
 * `doc`'s use of `limits`: { words, minutes, over, sections }, words and minutes whole percents
 * rounded down (null where the limit is unset), over the paths check fails ('' the doc, then each
 * section's /blocks/<n>, each once), sections a map of section path to its { words, minutes }.
 */
export function budgetOf(doc, limits) {
  const use = budgetUse(doc, limits) ?? { words: null, minutes: null, sections: [] };
  const over = [...new Set(overBudget(doc, limits).map((p) => p.path))];
  const sections = new Map(use.sections.map((s) => [s.path, { words: s.words, minutes: s.minutes }]));
  return { words: use.words, minutes: use.minutes, over, sections };
}
