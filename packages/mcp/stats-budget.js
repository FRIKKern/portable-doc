// SPDX-License-Identifier: Apache-2.0
// The stats tool's budget: the doc's, and each section's, use of a portable-doc.json budget in percents, as
// portable-doc stats shows it, and the paths over it, as check finds them. Both come from cli/budget.js.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { BUDGET_KEYS, budgetUse, budgetWrong, overBudget } from '../cli/budget.js';

// What each budget key limits, as portable-doc.json's budget reads it.
const ABOUT = {
  docWords: 'the most words in the whole doc',
  docMinutes: 'the most reading minutes for the whole doc',
  sectionWords: 'the most words in each top-level section',
  sectionMinutes: 'the most reading minutes for each top-level section',
};

/** The budget argument's schema: the keys of portable-doc.json's budget, each a whole number from 1. */
export const BUDGET = {
  type: 'object',
  properties: Object.fromEntries(BUDGET_KEYS.map((k) => [k, { type: 'integer', minimum: 1, description: ABOUT[k] }])),
  additionalProperties: false,
  description: 'size limits, as portable-doc.json budget; adds the percent of them the doc, and with sections: true each section, uses, and over, the paths check fails',
};

/**
 * `reply` (statsReply's answer for `args`) with args.budget's use added: budget: { words, minutes }, whole percents
 * rounded down and null where the limit is unset, the same on each section with sections: true, and over: the
 * paths ('' the doc, else a section's) that go over a limit, in check's order. No budget, the reply as it is.
 * A budget that is not portable-doc.json's (no paths) is InvalidParams naming the keys.
 */
export function withBudget(reply, args) {
  if (!Object.hasOwn(args, 'budget')) return reply;
  const wrong = budgetWrong(args.budget);
  if (wrong) throw new McpError(ErrorCode.InvalidParams, wrong);
  const use = budgetUse(args.doc, args.budget) ?? { words: null, minutes: null, sections: [] };
  const out = { ...reply, budget: { words: use.words, minutes: use.minutes } };
  if (reply.sections) {
    const by = new Map(use.sections.map((s) => [s.path, s]));
    out.sections = reply.sections.map((s) => ({ ...s, budget: { words: by.get(s.path)?.words ?? null, minutes: by.get(s.path)?.minutes ?? null } }));
  }
  out.over = [...new Set(overBudget(args.doc, args.budget).map((p) => p.path))];
  return out;
}
