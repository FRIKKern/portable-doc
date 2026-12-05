// SPDX-License-Identifier: Apache-2.0
// lint --summary and check --summary: the problems a run reported, counted by rule (check/rule for
// check) with the docs each reaches, the ten docs with the most problems, then the totals, so a team
// adopting lint on a large folder sees where to start. Every line fits 79 columns.

import { clip, graphemesOf } from './words.js';

const TOP = 10;
const NAME = 51; // the rule column: 51 + 2 + 8 (severity) + 2 + 8 (problems) + 2 + 6 (docs) = 79
const DOC = 69; // the doc column: 69 + 2 + 8 (problems) = 79

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const nameOf = (r) => (r.check === undefined ? r.rule : `${r.check}/${r.rule}`);

/** `text` padded with spaces to `width` graphemes, cut to fit first: its head kept and `…` last, or with `tail` its end kept and `…` first. */
function fit(text, width, tail = false) {
  let chars = graphemesOf(text);
  if (chars.length > width) chars = tail ? ['…', ...chars.slice(chars.length - width + 1)] : graphemesOf(clip(text, width - 1));
  return chars.join('') + ' '.repeat(Math.max(0, width - chars.length));
}

/**
 * The summary of the problems a run reported, each { file, rule, check?, severity? }, over `checked` docs:
 * { rules: [{ check?, rule, severity, problems, docs }], top: [{ doc, problems }], totals: { problems, rules, docs, checked } }.
 * A problem with no severity is a warning from lint and an error from any other check; a rule with
 * both is an error. Rules sort by problems, then docs, most first, then by name; the ten docs with
 * the most problems by problems, then by name.
 */
export function problemSummary(problems, checked) {
  const rules = new Map();
  const docs = new Map();
  for (const p of problems) {
    const severity = p.severity ?? (p.check === undefined || p.check === 'lint' ? 'warning' : 'error');
    const key = nameOf(p);
    if (!rules.has(key)) rules.set(key, { ...(p.check === undefined ? {} : { check: p.check }), rule: p.rule, severity, problems: 0, files: new Set() });
    const r = rules.get(key);
    r.problems += 1;
    r.files.add(p.file);
    if (severity === 'error') r.severity = 'error';
    docs.set(p.file, (docs.get(p.file) ?? 0) + 1);
  }
  const listed = Array.from(rules.values(), ({ files, ...r }) => ({ ...r, docs: files.size })).sort((a, b) => b.problems - a.problems || b.docs - a.docs || byName(nameOf(a), nameOf(b)));
  const top = Array.from(docs, ([doc, n]) => ({ doc, problems: n })).sort((a, b) => b.problems - a.problems || byName(a.doc, b.doc)).slice(0, TOP);
  return { rules: listed, top, totals: { problems: problems.length, rules: listed.length, docs: docs.size, checked } };
}

const ruleRow = (name, severity, problems, docs) => `${fit(name, NAME)}  ${severity.padEnd(8)}  ${`${problems}`.padStart(8)}  ${`${docs}`.padStart(6)}`;
const docRow = (doc, problems) => `${fit(doc, DOC, true)}  ${`${problems}`.padStart(8)}`;

/**
 * The summary as lines: a table of rule, severity, problems and docs affected; a blank line and the
 * docs with the most problems; then `total: N problems from R rules in D of C docs`. A long rule name
 * keeps its head and a long doc name its end, an ellipsis standing for the rest.
 */
export function summaryLines(s) {
  const { totals } = s;
  const total = `total: ${plural(totals.problems, 'problem')} from ${plural(totals.rules, 'rule')} in ${totals.docs} of ${plural(totals.checked, 'doc')}`;
  if (!s.rules.length) return [total];
  return [
    ruleRow(s.rules.some((r) => r.check !== undefined) ? 'check/rule' : 'rule', 'severity', 'problems', 'docs'),
    ...s.rules.map((r) => ruleRow(nameOf(r), r.severity, r.problems, r.docs)),
    '',
    docRow(totals.docs > TOP ? `the ${TOP} docs with the most` : 'doc', 'problems'),
    ...s.top.map((d) => docRow(d.doc, d.problems)),
    '',
    total,
  ];
}

/** The summary as printed text, each line ending in a newline. */
export const summaryText = (s) => summaryLines(s).map((l) => `${l}\n`).join('');
