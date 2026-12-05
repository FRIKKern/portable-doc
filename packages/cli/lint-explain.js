// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --rules` and `lint --explain <rule>`: each rule's meaning, fix and example, read
// from check --sarif's rule table (LINT_RULES, LINT_EXAMPLES), the one the docs site's Lint rules page reads.

import { LINT_EXAMPLES, LINT_FIXABLE, LINT_RULES } from './check-sarif.js';
import { RULES, lint } from './lint-core.js';
import { UsageError, closest, jsonText } from './shared.js';
import { shown } from './words.js';

/**
 * One rule as { rule, short, help, fix, offUntil }: `fix` when lint --fix repairs it (LINT_FIXABLE; its help
 * says so, and the docs site's test holds that to what --fix does), `offUntil` the portable-doc.json key the
 * rule needs before it flags anything (lint.headingCase, lint.terms, lint.dictionaries), null when it is on by default.
 */
export function ruleInfo(rule) {
  const [short, help] = LINT_RULES[rule];
  const config = LINT_EXAMPLES[rule].config?.lint;
  return { rule, short, help, fix: LINT_FIXABLE.has(rule), offUntil: config ? `lint.${Object.keys(config)[0]}` : null };
}

/** --rules: one line per rule in lint's order, its name, --fix when lint --fix repairs it, and what it flags; with `json` a list of ruleInfo. */
export function rulesText(json) {
  const all = RULES.map(ruleInfo);
  if (json) return jsonText(all);
  const width = RULES.reduce((most, r) => Math.max(most, r.length), 0);
  const line = (r) => `${r.rule.padEnd(width)}  ${r.fix ? '--fix' : '     '}  ${r.short}${r.offUntil ? ` (off until portable-doc.json sets ${r.offUntil})` : ''}\n`;
  return `${all.map(line).join('')}\n--fix: lint --fix repairs it. portable-doc lint --explain <rule> prints a rule's fix and an example.\n`;
}

/** The rule `name` names; an unknown one is a usage error naming the closest rule, else listing them. */
function known(name) {
  if (RULES.includes(name)) return name;
  const near = closest(name, RULES);
  throw new UsageError(`unknown rule ${shown(name)} in --explain; ${near === undefined ? `the rules: ${RULES.join(', ')}` : `did you mean ${near}?`}`);
}

/**
 * --explain: what rule `name` flags, its fix, whether lint --fix repairs it, a doc that fails it with
 * what lint prints for it, and the doc fixed; with `json` ruleInfo plus { example }.
 */
export function explainText(name, json) {
  const info = ruleInfo(known(name));
  const ex = LINT_EXAMPLES[info.rule];
  const problems = lint(structuredClone(ex.fails), shown, ex.options ?? {});
  const command = `portable-doc lint doc.json${ex.flags ? ` ${ex.flags}` : ''}`;
  // The example's doc: its blocks, under its title when it has one (heading-repeats-title).
  const docOf = (blocks) => (ex.title === undefined ? { blocks } : { title: ex.title, blocks });
  if (json) return jsonText({ ...info, example: { command, config: ex.config ?? null, fails: docOf(ex.fails), problems, fixed: docOf(ex.fixed) } });
  const doc = (blocks) => JSON.stringify(docOf(blocks), null, 2);
  return [
    `${info.rule}: ${info.short}.`,
    `Fix: ${info.help}`,
    info.fix ? 'lint --fix repairs it.' : 'lint --fix leaves it to you: the words are yours to choose.',
    ...(info.offUntil ? [`Off until portable-doc.json sets ${info.offUntil}.`] : []),
    '',
    ex.config ? `Fails, with this portable-doc.json:\n${JSON.stringify(ex.config, null, 2)}` : 'Fails:',
    doc(ex.fails),
    `${command} prints:`,
    ...problems.map((p) => `doc.json: ${p.rule} at ${shown(p.path)}: ${p.message}`),
    '',
    'Fixed:',
    doc(ex.fixed),
    '',
  ].join('\n');
}
