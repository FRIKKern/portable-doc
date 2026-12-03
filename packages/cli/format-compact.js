// SPDX-License-Identifier: Apache-2.0
// `--format compact` for check, lint and validate: one line per problem, file:line:col: severity
// check/rule: message, the classic form vim's quickfix list, grep and editors' problem matchers read.
// The line and column are the ones --sarif gives: the block's JSON pointer, or a bad JSON file's own
// spot; 1:1 when neither is known.

import { placer, spotOf } from './check-sarif.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** --format's value: 'compact', the one form it takes, or undefined when not given; anything else is a usage error. */
export function formatOf(value) {
  if (value === undefined || value === 'compact') return value;
  throw new UsageError(`--format takes compact, not ${shown(value)}`);
}

/**
 * Problems ({ file, check, rule, path, message, line?, column? }, `file` the name shown) as compact lines,
 * sorted by file, then line and column. `sources` maps each shown name to the JSON file it was read
 * from; a name not in it (stdin, a Markdown note) is at 1:1 unless the problem has its own line.
 * Lint problems are warnings, the others errors, as in --sarif.
 */
export function compactLines(problems, sources) {
  const place = placer();
  const rows = problems.map((p) => {
    const file = sources.get(p.file);
    const spot = file === undefined && !p.line ? null : spotOf(p, file, place);
    return { p, line: spot?.line ?? 1, column: spot?.column ?? 1 };
  });
  rows.sort((a, b) => (a.p.file < b.p.file ? -1 : a.p.file > b.p.file ? 1 : a.line - b.line || a.column - b.column));
  return rows.map(({ p, line, column }) => `${p.file}:${line}:${column}: ${p.check === 'lint' ? 'warning' : 'error'} ${p.check}/${p.rule}: ${shown(p.message)}\n`).join('');
}
