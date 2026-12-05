// SPDX-License-Identifier: Apache-2.0
// A criteria-progress block's rows as every text writer reads them: each criterion's label, its
// met/total, whether it is met (met reaches a total above 0), its detail, and how many are met.
// detail: 'total' folds the rows into one "Total" row, as the React renderer draws it; the count
// still names every criterion.

import { fmtNum, isMap, asList } from './util.js';

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const count = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && NUMBER.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const words = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? fmtNum(v) : '');
const row = (label, met, total, detail = '') => ({ label, met, total, done: total > 0 && met >= total, digits: `${fmtNum(met)}/${fmtNum(total)}`, detail });

/** { rows, met, of, line } of a criteria-progress block; rows is empty when it has none. */
export function criteriaRows(b) {
  const given = asList(isMap(b) ? b.rows : undefined).filter(isMap);
  const all = given.map((r) => row(words(r.label), count(r.met), count(r.total), typeof r.detail === 'string' ? r.detail.trim() : ''));
  const met = all.filter((r) => r.done).length;
  const rows = isMap(b) && b.detail === 'total' && all.length ? [row('Total', all.reduce((a, r) => a + r.met, 0), all.reduce((a, r) => a + r.total, 0))] : all;
  return { rows, met, of: all.length, line: `${met} of ${all.length} met` };
}
