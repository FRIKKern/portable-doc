// SPDX-License-Identifier: Apache-2.0
// portable-doc.json lint.severity: each lint rule as error, warning or off, so a team can make a heading
// jump fail the build and leave a long sentence as advice. Nothing Node-only, as config-parse.js reads it.

/** The severities lint.severity takes for a rule. */
export const SEVERITIES = ['error', 'warning', 'off'];
/** The values check --fail-on takes: the least severity that fails the run. */
export const FAIL_ON = ['error', 'warning'];

/** A problem row's severity: its own, else warning for lint and error for every other check, as today. */
export const severityOf = (p) => p.severity ?? (p.check === 'lint' ? 'warning' : 'error');

/** The rules lint.severity turns off, added to `ignore` (a Set of rule names to leave out). */
export function withOff(ignore, severity) {
  const out = new Set(ignore);
  for (const [rule, level] of Object.entries(severity ?? {})) if (level === 'off') out.add(rule);
  return out;
}

/** Lint problems with their severity from lint.severity (warning when a rule is not listed); without a map, as they are. */
export const rated = (problems, severity) => (severity ? problems.map((p) => ({ ...p, severity: severity[p.rule] ?? 'warning' })) : problems);

/** check's rows ({ check, rule, ... }) with their severity under lint.severity: lint's from the map, the other checks' error; without a map, as they are. */
export const checkRated = (rows, severity) => (severity ? rows.map((p) => ({ ...p, severity: p.check === 'lint' ? (severity[p.rule] ?? 'warning') : 'error' })) : rows);

/** Whether check fails on `problems` with --fail-on `failOn`: any problem for warning, an error for error. */
export const failing = (problems, failOn = 'warning') => (failOn === 'error' ? problems.some((p) => severityOf(p) === 'error') : problems.length > 0);
