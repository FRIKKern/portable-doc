// SPDX-License-Identifier: Apache-2.0
// The lint tool on a list of { name, doc }: each doc's problems under its name, sorted by name as
// portable-doc lint <folder> walks its files, and a summary by rule, the one set of options applying
// to all. Each doc goes through the code lint --json runs (lint-options.js on ../cli/lint-core.js and,
// with fix, ../cli/lint-fix.js). tools/lint.js takes the arguments.

import path from 'node:path';
import { RULES, fixing, lintFix, lintOptions, lintProblems } from './lint-options.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_LINT_DOCS = 200;

const quoted = (s) => JSON.stringify(s.slice(0, 80));
// A name a folder could hold: a relative path such as guide/setup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

/** The list checked and sorted by name, as lint <folder> sorts its files; InvalidParams for a bad entry, a name given twice or too many docs. */
function named(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_LINT_DOCS) throw bad(`docs must be an array of 1 to ${MAX_LINT_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  return [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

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
