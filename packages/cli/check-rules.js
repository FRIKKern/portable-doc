// SPDX-License-Identifier: Apache-2.0
// check --only and --rule, and MCP check's only_checks and rule: the checks a run keeps and the rules
// it reports. Nothing Node-only, so MCP check reads the same names.

import { CODES } from '@portable-doc/validate';
import { BUDGET_RULES } from './budget.js';
import { closest } from './closest.js';
import { IMAGE_SIZE_RULES } from './image-size-check.js';
import { STRUCTURE_RULES } from './kinds.js';
import { MASTER_RULES } from './master-rules.js';
import { RULES } from './lint-core.js';
import { VARS_RULES } from './vars.js';

/** The rules check's approval check (approval.js) reports. */
export const APPROVAL_RULES = ['unapproved', 'approval-stale'];

/** Each rule a check reports, and its check: validate's codes, lint's rules, links' missing (dead-link names it too), budget's limits, structure's and image-size's. */
export const RULE_CHECK = new Map([
  ...CODES.map((c) => [c, 'validate']),
  ...RULES.map((r) => [r, 'lint']),
  ['missing', 'links'],
  ['dead-link', 'links'],
  ...Object.values(BUDGET_RULES).map((r) => [r, 'budget']),
  ...STRUCTURE_RULES.map((r) => [r, 'structure']),
  ...IMAGE_SIZE_RULES.map((r) => [r, 'image-size']),
  ...VARS_RULES.map((r) => [r, 'vars']),
  ...MASTER_RULES.map((r) => [r, 'master']),
  ...APPROVAL_RULES.map((r) => [r, 'approval']),
]);
/** Every name --rule takes. */
export const CLI_RULE_NAMES = [...RULE_CHECK.keys()];
/** Every name MCP check's rule takes: not structure's, as MCP check has no kinds, nor image-size's, as it reads no files, nor vars', as it has no vars, nor master's, as it reads no master files, nor approval's, as it has no approvals. */
export const RULE_NAMES = CLI_RULE_NAMES.filter((r) => !['structure', 'image-size', 'vars', 'master', 'approval'].includes(RULE_CHECK.get(r)));

/** ". Did you mean x?" for the name in `names` closest to `name`, or nothing. */
export const near = (name, names) => {
  const n = closest(name, names);
  return n === undefined ? '' : `. Did you mean ${n}?`;
};

/** The first of `names` not in `known`, or undefined. */
export const unknownOf = (names, known) => names.find((n) => !known.includes(n));

/** The rules `names` asks for, as the rows name them (dead-link is links' missing). */
export const wantedRules = (names) => new Set(names.map((n) => (n === 'dead-link' ? 'missing' : n)));

/** The checks that report one of `wanted`. */
export const checksOf = (wanted) => new Set([...wanted].map((r) => RULE_CHECK.get(r)));

/** The first rule in `wanted` whose check is not in `run`, with its check, or undefined. */
export function unreached(wanted, run) {
  for (const r of wanted) if (!run.includes(RULE_CHECK.get(r))) return { rule: r, check: RULE_CHECK.get(r) };
  return undefined;
}

/** Whether row `p` is one of `wanted` (a read row is always kept: a file that cannot be read is never filtered away). */
export const isWanted = (wanted) => (p) => p.check === 'read' || (wanted.has(p.rule) && RULE_CHECK.get(p.rule) === p.check);
