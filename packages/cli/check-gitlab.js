// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --gitlab`: check's problems as a GitLab Code Quality report, the JSON list a
// merge request's Code Quality widget reads: an issue per problem on its file and the line its block
// starts on (as --sarif places it), with a fingerprint that stays the same while the problem does.

import { createHash } from 'node:crypto';
import { placer, relativePath, spotOf } from './check-sarif.js';

/** How much each check's problems weigh in GitLab: a doc that does not validate, or a dead link, is major; lint is minor. */
export const SEVERITY = { validate: 'major', lint: 'minor', links: 'major', read: 'major' };

/**
 * Each problem's fingerprint, in order: a hash of its file (from the working folder), check/rule and block path, so
 * the same problem keeps it across runs and line moves; a second problem at the same spot adds its count so none is
 * merged away. `sources` maps each shown name to its file. --gitlab and check --baseline both use it.
 */
export function fingerprints(problems, sources) {
  const seen = new Map();
  return problems.map((p) => {
    const key = [relativePath(sources.get(p.file) ?? p.file), `${p.check}/${p.rule}`, p.path].join('\u0000');
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return createHash('sha256').update(n ? `${key}\u0000${n}` : key).digest('hex');
  });
}

/**
 * check's problems ({ file, check, rule, path, message, line?, column? }, `file` the name shown) as GitLab Code Quality
 * issues, each with its fingerprint (above). `sources` maps each shown name to its file.
 */
export function gitlabIssues(problems, sources) {
  const place = placer();
  const prints = fingerprints(problems, sources);
  return problems.map((p, i) => {
    const file = sources.get(p.file) ?? p.file;
    const spot = spotOf(p, file, place);
    return {
      description: `${p.message} (${p.check} ${p.rule} at ${p.path || '(root)'})`,
      check_name: `${p.check}/${p.rule}`,
      fingerprint: prints[i],
      // lint.severity's error is major and its warning minor, as validate's and lint's are by default.
      severity: p.severity ? (p.severity === 'error' ? 'major' : 'minor') : SEVERITY[p.check] ?? 'major',
      location: { path: relativePath(file), lines: { begin: spot ? spot.line : 1 } },
    };
  });
}
