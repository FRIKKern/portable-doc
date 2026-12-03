// SPDX-License-Identifier: Apache-2.0
// `--format compact` for check, lint and validate: one `file:line:col: severity check/rule: message`
// line per problem, the classic form vim's quickfix list, grep and editors' problem matchers read,
// at the line and column --sarif gives the problem's block.

import { placer, spotOf } from './check-sarif.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** Whether --format's value asks for the compact lines: compact is the one value; anything else is a usage error. */
export function compactFormat(value) {
  if (value === undefined) return false;
  if (value !== 'compact') throw new UsageError(`--format takes compact, not ${shown(value)}`);
  return true;
}

/** A file that cannot be read, parsed or taken as a doc, as a problem: check read, rule its kind, at its line and column when known. */
export const readProblem = (file, f) => ({ file, check: 'read', rule: f.kind, path: '', message: f.message, ...(f.line ? { line: f.line, column: f.column } : {}) });

/**
 * Problems ({ file, check, rule, path, message, line?, column? }, `file` the name shown) as compact lines,
 * sorted by file, then line. `sources` maps a shown name to the file its block lines are read from; a name
 * not in it, or a file that does not parse at a known place, is at 1:1. Lint is a warning, the rest errors.
 */
export function compactLines(problems, sources) {
  const place = placer();
  const rows = problems.map((p) => {
    const file = sources.get(p.file);
    const spot = file === undefined && !p.line ? null : spotOf(p, file, place);
    return { p, line: spot?.line ?? 1, column: spot?.column ?? 1 };
  });
  rows.sort((a, b) => (a.p.file < b.p.file ? -1 : a.p.file > b.p.file ? 1 : a.line - b.line));
  return rows.map(({ p, line, column }) => `${shown(p.file)}:${line}:${column}: ${p.check === 'lint' ? 'warning' : 'error'} ${p.check}/${p.rule}: ${shown(p.message)}\n`).join('');
}
