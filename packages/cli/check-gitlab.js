// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --gitlab`: check's problems as a GitLab Code Quality report, the JSON list a
// merge request's Code Quality widget reads: an issue per problem on its file and the line its block
// starts on (as --sarif places it), with a fingerprint that stays the same while the problem does.

import { createHash } from 'node:crypto';
import { placer, relativePath, spotOf } from './check-sarif.js';

/** How much each check's problems weigh in GitLab: a doc that does not validate, or a dead link, is major; lint is minor. */
export const SEVERITY = { validate: 'major', lint: 'minor', links: 'major', read: 'major' };

/**
 * check's problems ({ file, check, rule, path, message, line?, column? }, `file` the name shown) as GitLab Code Quality
 * issues. `sources` maps each shown name to its file; `texts`, as placer's. The fingerprint hashes the file, check/rule and block path, so
 * the same problem keeps it across runs; a second problem at the same spot adds its count so none is merged away.
 */
export function gitlabIssues(problems, sources, texts) {
  const place = placer(texts);
  const seen = new Map();
  return problems.map((p) => {
    const file = sources.get(p.file) ?? p.file;
    const at = relativePath(file);
    const rule = `${p.check}/${p.rule}`;
    const key = [at, rule, p.path].join('\u0000');
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const spot = spotOf(p, file, place);
    return {
      description: `${p.message} (${p.check} ${p.rule} at ${p.path || '(root)'})`,
      check_name: rule,
      fingerprint: createHash('sha256').update(n ? `${key}\u0000${n}` : key).digest('hex'),
      severity: SEVERITY[p.check] ?? 'major',
      location: { path: at, lines: { begin: spot ? spot.line : 1 } },
    };
  });
}
