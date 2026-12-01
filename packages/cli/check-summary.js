// SPDX-License-Identifier: Apache-2.0
// validate --summary and explain --summary: how many docs were checked, how
// they fared, and how often each error code was met, most frequent first.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The summary of check()'s results: { docs, valid, invalid, unreadable, codes: [{ code, errors, docs }] }.
 * Codes count the listed errors only (a doc's errors past the limit have no code), sorted by
 * errors, then docs, most first, then by code.
 */
export function summary(results) {
  const counts = { docs: results.length, valid: 0, invalid: 0, unreadable: 0 };
  const byCode = new Map();
  for (const r of results) {
    if (r.failure) counts.unreadable += 1;
    else if (r.ok) counts.valid += 1;
    else {
      counts.invalid += 1;
      const seen = new Set();
      for (const e of r.errors) {
        if (!byCode.has(e.code)) byCode.set(e.code, { code: e.code, errors: 0, docs: 0 });
        const c = byCode.get(e.code);
        c.errors += 1;
        if (!seen.has(e.code)) c.docs += 1;
        seen.add(e.code);
      }
    }
  }
  const codes = Array.from(byCode.values()).sort((a, b) => b.errors - a.errors || b.docs - a.docs || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  return { ...counts, codes };
}

/** The summary as lines: `N docs: M valid, K invalid, J unreadable`, then `code E in D docs` per code. */
export const summaryLines = (s) => [
  `${plural(s.docs, 'doc')}: ${s.valid} valid, ${s.invalid} invalid, ${s.unreadable} unreadable`,
  ...s.codes.map((c) => `${c.code} ${c.errors} in ${plural(c.docs, 'doc')}`),
];
