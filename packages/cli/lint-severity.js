// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's lint.severity: each rule's problems an error, a warning or off. Nothing Node-only,
// so lint, check and the MCP lint and check tools give each problem the same severity.

/** The values lint.severity gives a rule; a rule it does not name stays a warning, as every lint problem was before. */
export const SEVERITIES = ['error', 'warning', 'off'];

/** The rules `severity` (lint.severity, or none) turns off: left out, as --ignore leaves them, and not fixed. */
export const offRules = (severity) => Object.keys(severity ?? {}).filter((rule) => severity[rule] === 'off');

/** Lint `problems` each with its severity from `severity`, warning for a rule it does not name; with no lint.severity, as they are. */
export const withSeverity = (problems, severity) =>
  severity ? problems.filter((p) => severity[p.rule] !== 'off').map((p) => ({ ...p, severity: severity[p.rule] ?? 'warning' })) : problems;

/** A check row's severity: a lint problem's own (warning unless lint.severity makes it an error), any other check's an error. */
export const severityOf = (p) => (p.check === 'lint' ? (p.severity ?? 'warning') : 'error');
