// SPDX-License-Identifier: Apache-2.0
// The lint tool on a list of { name, doc }: each doc's problems under its name, sorted by name, as
// portable-doc lint --json prints { file, problems } for a folder holding those docs, and a count by rule.
// Each doc goes through the lint tool's own one-doc code (lint-options.js), so the options apply to all.
// tools/lint.js takes the arguments.

import { fixing, lintFix, lintOptions, lintProblems } from './lint-options.js';
import { namedDocs } from './outline-sets.js';

/** { by_rule, docs_with_problems }: how many problems each rule found across the docs (rules that found none left out), and how many docs have any. */
export function lintSummary(rows) {
  const byRule = {};
  for (const row of rows) for (const p of row.problems) byRule[p.rule] = (byRule[p.rule] ?? 0) + 1;
  return { by_rule: byRule, docs_with_problems: rows.filter((row) => row.problems.length > 0).length };
}

/**
 * The lint tool for `args.docs`, the other arguments applying to each doc: { docs: [{ name, problems }], summary },
 * or with fix: true each row { name, doc, fixed, problems, valid } as the one-doc fix gives it, problems those left.
 */
export function lintSets(args, size) {
  const fix = fixing(args);
  lintOptions(args);
  const one = (doc) => Object.assign({}, args, { doc });
  const rows = namedDocs(args.docs, size).map(({ name, doc }) => Object.assign({ name }, fix ? lintFix(one(doc)) : { problems: lintProblems(one(doc)) }));
  return { docs: rows, summary: lintSummary(rows) };
}
