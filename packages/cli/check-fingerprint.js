// SPDX-License-Identifier: Apache-2.0
// What check's fingerprint is a hash of, with no node: import, so the playground can hold problems by the same
// identity --gitlab, check --baseline and check --new-since use: a problem's file, check/rule and block path.

/**
 * Each problem's fingerprint key, in order: its file (`fileOf`, as named for the fingerprint), check/rule and block
 * path; a second problem at the same spot adds its count so none is merged away. check-gitlab.js hashes these.
 */
export function fingerprintKeys(problems, fileOf = (p) => p.file) {
  const seen = new Map();
  return problems.map((p) => {
    const key = [fileOf(p), `${p.check}/${p.rule}`, p.path].join('\u0000');
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n ? `${key}\u0000${n}` : key;
  });
}
