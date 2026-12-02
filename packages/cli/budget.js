// SPDX-License-Identifier: Apache-2.0
// Size budgets: the most words and reading minutes a doc, or one of its top-level sections, may
// take, set in portable-doc.json's budget and given to MCP check. Counted as stats and stats
// --sections count them, so the numbers check names are the numbers stats prints.

import { stats } from './doc-stats.js';
import { sectionStats } from './section-stats.js';

/** The limits a budget may set, each a whole number from 1. */
export const BUDGET_KEYS = ['docWords', 'docMinutes', 'sectionWords', 'sectionMinutes'];
/** Each limit's rule, as check names it (budget doc-words). */
export const BUDGET_RULES = { docWords: 'doc-words', docMinutes: 'doc-minutes', sectionWords: 'section-words', sectionMinutes: 'section-minutes' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What is wrong with `limits` (named `at`), or null: a map of BUDGET_KEYS to whole numbers from 1. */
function limitsWrong(limits, at, also = []) {
  if (!isMap(limits)) return `"${at}" must be an object such as { "docWords": 3000 }`;
  for (const [key, value] of Object.entries(limits)) {
    if (also.includes(key)) continue;
    if (!BUDGET_KEYS.includes(key)) return `unknown key "${at}.${key}"; the budget keys: ${[...BUDGET_KEYS, ...also].join(', ')}`;
    if (!(Number.isInteger(value) && value >= 1)) return `"${at}.${key}" must be a whole number from 1`;
  }
  return null;
}

/**
 * What is wrong with a budget, or null. `withPaths` takes "paths", a map of folder (from the
 * config's folder, such as "reference/") to its own limits, which win over the budget's for the docs under it.
 */
export function budgetWrong(budget, withPaths = false) {
  const wrong = limitsWrong(budget, 'budget', withPaths ? ['paths'] : []);
  if (wrong || budget.paths === undefined) return wrong;
  if (!isMap(budget.paths)) return '"budget.paths" must be an object such as { "reference/": { "docWords": 10000 } }';
  for (const [folder, limits] of Object.entries(budget.paths)) {
    if (folderOf(folder) === '') return `"budget.paths" needs a folder name, not "${folder}"`;
    const bad = limitsWrong(limits, `budget.paths.${folder}`);
    if (bad) return bad;
  }
  return null;
}

// A paths key as a folder prefix: "./reference" and "reference/" are both "reference/".
export const folderOf = (key) => {
  const name = key.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  return name === '' || name === '.' ? '' : `${name}/`;
};

const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const over = (key, at, what, n, unit, limit) => ({ rule: BUDGET_RULES[key], path: at, message: `${what} ${unit === 'words' ? `has ${n} words` : `takes ${n} min to read`}, over the budget of ${limit} (${key})` });

/** `doc`'s problems over `limits`, as { rule, path, message }: the doc's first, then each section's in order. */
export function overBudget(doc, limits) {
  const out = [];
  const s = stats(doc);
  if (limits.docWords !== undefined && s.words > limits.docWords) out.push(over('docWords', '', 'the doc', s.words, 'words', limits.docWords));
  if (limits.docMinutes !== undefined && s.minutes > limits.docMinutes) out.push(over('docMinutes', '', 'the doc', s.minutes, 'minutes', limits.docMinutes));
  if (limits.sectionWords === undefined && limits.sectionMinutes === undefined) return out;
  for (const part of sectionStats(blocksOf(doc))) {
    const name = part.heading === null ? 'the intro' : `the section ${JSON.stringify(part.heading)}`;
    if (limits.sectionWords !== undefined && part.words > limits.sectionWords) out.push(over('sectionWords', part.path, name, part.words, 'words', limits.sectionWords));
    if (limits.sectionMinutes !== undefined && part.minutes > limits.sectionMinutes) out.push(over('sectionMinutes', part.path, name, part.minutes, 'minutes', limits.sectionMinutes));
  }
  return out;
}
