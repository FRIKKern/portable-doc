// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --github`'s annotations within GitHub's limits: GitHub shows at most 10 error and
// 10 warning annotations per step and drops the rest unseen, so check prints them sorted by file and
// line, the first `limit` of each kind, then one ::notice saying how many more and the rest as plain lines.

import { placer, spotOf } from './check-sarif.js';
import { githubError } from './check.js';
import { number } from './shared.js';
import { shown } from './words.js';

/** How many error and how many warning annotations GitHub shows per step. */
export const ANNOTATION_LIMIT = 10;

/** --annotation-limit's value: a whole number from 1 to 50 (GitHub's cap per job), 10 when not given. */
export const annotationLimit = (value) => number('--annotation-limit', value, { max: 50, fallback: ANNOTATION_LIMIT });

/** A problem's own severity (a lint rule lint.severity sets), else validate and a file it cannot read are errors; lint, links and budget warnings. */
const kindOf = (p) => p.severity ?? (p.check === 'validate' || p.check === 'read' ? 'error' : 'warning');

const annotation = (p) =>
  p.check === 'read'
    ? githubError({ file: p.file, title: p.rule, line: p.line, col: p.column }, p.message)
    : githubError({ file: p.file, title: `${p.check} ${p.rule}` }, `${p.path || '(root)'}: ${p.message}`, kindOf(p));

const plain = (p) => (p.check === 'read' ? `${shown(p.file)}: ${shown(p.message)}` : `${shown(p.file)}: ${p.check} ${p.rule} at ${shown(p.path) || '(root)'}: ${shown(p.message)}`);

const several = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * check's problems ({ file, check, rule, path, message, line?, column? }) as --github's lines: sorted by file,
 * then line and column (as --format compact places them), at most `limit` ::error and `limit` ::warning
 * annotations, then, when any are left over, one ::notice counting them and a plain line for each.
 * `sources` maps each shown name to its file (null for stdin); `summary` is true when a job summary is written.
 */
export function annotationLines(problems, sources, limit, summary) {
  const place = placer();
  const none = () => null;
  const rows = problems.map((p, n) => ({ p, n, ...(spotOf(p, sources.get(p.file), sources.get(p.file) ? place : none) ?? { line: 1, column: 1 }) }));
  rows.sort((a, b) => (a.p.file < b.p.file ? -1 : a.p.file > b.p.file ? 1 : a.line - b.line || a.column - b.column || a.n - b.n));
  const shownOf = { error: 0, warning: 0 };
  const left = { error: 0, warning: 0 };
  const rest = [];
  let out = '';
  for (const { p } of rows) {
    const kind = kindOf(p);
    if (shownOf[kind] < limit) {
      shownOf[kind] += 1;
      out += `${annotation(p)}\n`;
    } else {
      left[kind] += 1;
      rest.push(p);
    }
  }
  const more = [left.error ? several(left.error, 'error') : '', left.warning ? several(left.warning, 'warning') : ''].filter(Boolean);
  if (!more.length) return out;
  const where = summary ? 'listed in the lines below and counted in the job summary' : 'listed in the lines below';
  out += `${githubError({ title: 'check' }, `${more.join(' and ')} more, past the ${limit} of each annotated; ${where}`, 'notice')}\n`;
  return out + rest.map((p) => `${plain(p)}\n`).join('');
}
