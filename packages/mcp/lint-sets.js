// SPDX-License-Identifier: Apache-2.0
// The lint tool on a list of { name, doc }: each doc linted with the same options, as portable-doc lint <folder>
// --json lints each doc under it (by the lint tool's own lintProblems and lintFix, so the rows are the same),
// with a summary by rule. tools/lint.js takes the arguments.

import { isName } from './graph.js';
import { RULES, fixing, lintFix, lintOptions, lintProblems } from './lint-options.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_LINT_DOCS = 200;

const quoted = (s) => JSON.stringify(s.slice(0, 80));

/** The list checked and sorted by name, as lint <folder> walks its files; InvalidParams for a bad entry, a name given twice or too many docs. */
function named(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_LINT_DOCS) throw bad(`docs must be an array of 1 to ${MAX_LINT_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  return [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** { by_rule: { rule: count } in rule order, docs_with_problems } over the rows' problems. */
function summary(rows) {
  const counts = new Map();
  for (const { problems } of rows) for (const { rule } of problems) counts.set(rule, (counts.get(rule) ?? 0) + 1);
  return {
    by_rule: Object.fromEntries(RULES.filter((r) => counts.has(r)).map((r) => [r, counts.get(r)])),
    docs_with_problems: rows.filter((r) => r.problems.length > 0).length,
  };
}

/**
 * { docs: [{ name, problems }], summary } for `args.docs`, sorted by name, each doc's problems those
 * portable-doc lint <folder> --json gives it under that name; the other arguments (already with config
 * applied) hold for every doc. With fix: true each row is { name, doc, fixed, problems, valid }, as fix
 * gives for one doc, and the summary counts the problems left.
 */
export function lintSets(args, size) {
  const sorted = named(args.docs, size);
  const fix = fixing(args);
  lintOptions(args); // a wrong option is InvalidParams once, before any doc
  const rows = sorted.map(({ name, doc }) => {
    const one = { ...args, doc };
    delete one.docs;
    return { name, ...(fix ? lintFix(one) : { problems: lintProblems(one) }) };
  });
  return { docs: rows, summary: summary(rows) };
}
