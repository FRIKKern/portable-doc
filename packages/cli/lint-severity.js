// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's lint.severity: each lint rule's weight, "error", "warning" (every rule's default) or
// "off". Nothing Node-only, so the MCP tools and the playground weigh rows as the CLI does.

import { shown } from './shown.js';
import { UsageError } from './usage-error.js';

/** The values lint.severity takes. */
export const SEVERITIES = ['error', 'warning', 'off'];

/** The rules lint.severity turns off: left out, and left unfixed, as --ignore leaves them. */
export const offRules = (severity) => Object.keys(severity ?? {}).filter((rule) => severity[rule] === 'off');

/** Lint rows each with its `severity` from lint.severity (a rule not named: warning); with no lint.severity, the rows as they are. */
export const withSeverity = (rows, severity) => (severity ? rows.filter((p) => severity[p.rule] !== 'off').map((p) => ({ ...p, severity: severity[p.rule] ?? 'warning' })) : rows);

/** A problem row's severity: its own; else lint's a warning and every other check's an error. */
export const severityOf = (p) => p.severity ?? (p.check === 'lint' ? 'warning' : 'error');

/** check --fail-on's value: 'warning', the default, fails on any problem; 'error' only on errors. */
export function failOnOf(value) {
  if (value === undefined || value === 'warning' || value === 'error') return value ?? 'warning';
  throw new UsageError(`--fail-on takes error or warning, not ${shown(value)}`);
}
