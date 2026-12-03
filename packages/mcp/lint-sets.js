// SPDX-License-Identifier: Apache-2.0
// The lint tool on a list of { name, doc }: each doc's problems under its name, sorted by name as
// portable-doc lint <folder> walks its files, and a summary by rule, the one set of options applying
// to all. Each doc goes through the code lint --json runs (lint-options.js on ../cli/lint-core.js and,
// with fix, ../cli/lint-fix.js). tools/lint.js takes the arguments.

import { RULES, fixing, lintFix, lintOptions, lintProblems } from './lint-options.js';
import { MAX_OUTLINE_DOCS, named } from './outline-sets.js';

export const MAX_LINT_DOCS = MAX_OUTLINE_DOCS;

/** { by_rule, docs_with_problems } for the rows: each rule with problems to its count, in rule order, and how many docs have any. */
export function summary(rows) {
  const counts = new Map();
  for (const row of rows) for (const p of row.problems) counts.set(p.rule, (counts.get(p.rule) ?? 0) + 1);
  return {
    by_rule: Object.fromEntries(RULES.filter((r) => counts.has(r)).map((r) => [r, counts.get(r)])),
    docs_with_problems: rows.filter((row) => row.problems.length > 0).length,
  };
}

/**
 * lint on a list of { name, doc }, `args` the tool's other arguments (config already applied):
 * { docs: [{ name, problems }], summary }, the problems lint --json lists for a folder holding those
 * docs under those names; with fix: true each row is lintFix's reply for its doc under its name.
 */
export function lintSets(docs, size, args) {
  const sorted = named(docs, size);
  lintOptions(args); // a wrong option is InvalidParams before any doc is linted
  const fix = fixing(args);
  const rows = sorted.map(({ name, doc }) => ({ name, ...(fix ? lintFix({ ...args, doc }) : { problems: lintProblems({ ...args, doc }) }) }));
  return { docs: rows, summary: summary(rows) };
}
