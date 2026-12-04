// SPDX-License-Identifier: Apache-2.0
// The lint tool on a list of { name, doc }: each doc's problems under its name, sorted by name as
// portable-doc lint <folder> walks its files, and a summary by rule, the one set of options applying
// to all. Each doc goes through the code lint --json runs (lint-options.js on ../cli/lint-core.js and,
// with fix, ../cli/lint-fix.js). tools/lint.js takes the arguments.

import path from 'node:path';
import { target } from '../cli/link-list.js';
import { headings } from '../cli/lint-core.js';
import { anchorLinks } from '../cli/lint-linked.js';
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
 * docs under those names; with fix: true each row is lintFix's reply for its doc under its name. linked-heading-id
 * counts the links of every doc sent, a relative one resolved from its doc's name as links --check resolves it from its file;
 * link-target-mismatch reads the headings of the doc sent that such a link goes to.
 */
export function lintSets(docs, size, args) {
  const sorted = named(docs, size);
  lintOptions(args); // a wrong option is InvalidParams before any doc is linted
  const fix = fixing(args);
  const at = (from, href) => path.posix.normalize(path.posix.join(path.posix.dirname(from), target(href)));
  const blocks = sorted.map(({ name, doc }) => ({ name, blocks: Array.isArray(doc) ? doc : doc.blocks }));
  const linked = anchorLinks(blocks, at);
  const heads = new Map(blocks.map((d) => [d.name, headings(d.blocks)]));
  const headingsOf = (name) => (href) => heads.get(at(name, href));
  const rows = sorted.map(({ name, doc }) => ({ name, ...(fix ? lintFix({ ...args, doc }, linked.get(name), name, headingsOf(name)) : { problems: lintProblems({ ...args, doc }, linked.get(name), name, headingsOf(name)) }) }));
  return { docs: rows, summary: summary(rows) };
}
