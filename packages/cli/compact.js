// SPDX-License-Identifier: Apache-2.0
// `--format compact` for check, lint and validate: one `file:line:col: severity check/rule: message`
// line per problem, the classic form vim's quickfix list, grep and editors' problem matchers read.
// The line and column are --sarif's: the block's JSON pointer in the file, or 1:1 when not known.

import { placer, spotOf } from './check-sarif.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** --format's value: 'compact', or one of `more` (markdown, ndjson); undefined when not given; anything else a usage error. */
export function formatOf(value, more = []) {
  if (value === undefined || value === 'compact' || more.includes(value)) return value;
  const all = ['compact', ...more];
  throw new UsageError(`--format takes ${all.length > 2 ? `${all.slice(0, -1).join(', ')} or ${all.at(-1)}` : all.join(' or ')}, not ${shown(value)}`);
}

/** A file that cannot be read, parsed or taken as a doc, as a problem row: check read, its kind as the rule. */
export const failureRow = (file, f) => ({ file, check: 'read', rule: f.kind, path: '', message: f.message, ...(f.line ? { line: f.line, column: f.column } : {}) });

// A problem's severity: its own (a lint rule lint.severity sets), else warning for lint and error for the rest.
export const severity = (p) => p.severity ?? (p.check === 'lint' ? 'warning' : 'error');

/**
 * Problems ({ file, check, rule, path, message, line?, column? }, `file` the name shown) as compact lines,
 * sorted by file, then line and column. `sources` maps a shown name to the file to find its blocks in;
 * a name it lacks (stdin, a Markdown note) is placed at 1:1 unless its row has a line.
 */
export function compactLines(problems, sources = new Map()) {
  const place = placer();
  const none = () => null;
  const rows = problems.map((p, n) => ({ p, n, ...(spotOf(p, sources.get(p.file), sources.has(p.file) ? place : none) ?? { line: 1, column: 1 }) }));
  rows.sort((a, b) => (a.p.file < b.p.file ? -1 : a.p.file > b.p.file ? 1 : a.line - b.line || a.column - b.column || a.n - b.n));
  return rows.map(({ p, line, column }) => `${shown(p.file)}:${line}:${column}: ${severity(p)} ${p.check}/${p.rule}: ${shown(p.message)}\n`).join('');
}
