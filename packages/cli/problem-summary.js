// SPDX-License-Identifier: Apache-2.0
// lint --summary and check --summary: the problems reported, counted per rule (or check/rule) with
// the docs each touches, the ten docs with the most, and totals, as an 80-column table or an object.

const WIDTH = 80;
const TOP = 10;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The summary of `rows`, each { doc, rule, severity }: { rules: [{ rule, severity, problems, docs }],
 * top: [{ doc, problems }], totals: { problems, docs, rules } }. Rules are sorted by problems, then
 * docs, most first, then by name; top is the ten docs with the most problems, then by name.
 */
export function problemSummary(rows) {
  const rules = new Map();
  const docs = new Map();
  for (const r of rows) {
    const key = `${r.rule}\n${r.severity}`;
    if (!rules.has(key)) rules.set(key, { rule: r.rule, severity: r.severity, problems: 0, docs: new Set() });
    const entry = rules.get(key);
    entry.problems += 1;
    entry.docs.add(r.doc);
    docs.set(r.doc, (docs.get(r.doc) ?? 0) + 1);
  }
  const listed = [...rules.values()].map((e) => ({ ...e, docs: e.docs.size })).sort((a, b) => b.problems - a.problems || b.docs - a.docs || byName(a.rule, b.rule) || byName(a.severity, b.severity));
  const top = [...docs].map(([doc, problems]) => ({ doc, problems })).sort((a, b) => b.problems - a.problems || byName(a.doc, b.doc)).slice(0, TOP);
  return { rules: listed, top, totals: { problems: rows.length, docs: docs.size, rules: listed.length } };
}

/** `text` cut to `width` characters: its end replaced by an ellipsis, or with `fromStart` its start, so a path keeps its file name. */
export function clip(text, width, fromStart = false) {
  const chars = [...text];
  if (chars.length <= width) return text;
  return fromStart ? `…${chars.slice(chars.length - width + 1).join('')}` : `${chars.slice(0, width - 1).join('')}…`;
}

const left = (text, width) => text + ' '.repeat(Math.max(0, width - [...text].length));
const right = (text, width) => ' '.repeat(Math.max(0, width - [...text].length)) + text;

/** The summary as lines no wider than 80 columns: the rule table, the docs with the most problems, then the totals. */
export function summaryText(s) {
  const total = `${plural(s.totals.problems, 'problem')} in ${plural(s.totals.docs, 'doc')} from ${plural(s.totals.rules, 'rule')}`;
  if (!s.rules.length) return 'summary: no problems\n';
  const name = WIDTH - 2 - 8 - 2 - 8 - 2 - 6;
  const row = (rule, severity, problems, docs) => `${left(clip(rule, name), name)}  ${left(severity, 8)}  ${right(String(problems), 8)}  ${right(String(docs), 6)}`;
  const doc = WIDTH - 2 - 8;
  const out = [
    row('rule', 'severity', 'problems', 'docs'),
    ...s.rules.map((r) => row(r.rule, r.severity, r.problems, r.docs)),
    '',
    `${left(`the ${s.top.length === 1 ? 'doc' : `${s.top.length} docs`} with the most`, doc)}  ${right('problems', 8)}`,
    ...s.top.map((t) => `${left(clip(t.doc, doc, true), doc)}  ${right(String(t.problems), 8)}`),
    '',
    total,
  ];
  return `${out.join('\n')}\n`;
}
