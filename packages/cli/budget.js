// SPDX-License-Identifier: Apache-2.0
// Size budgets: the most words and reading minutes a doc, or one of its top-level sections, may
// take, set in portable-doc.json's budget and given to MCP check. Counted as stats and stats
// --sections count them, so the numbers check names are the numbers stats prints.

import fs from 'node:fs';
import path from 'node:path';
import { stats } from './doc-stats.js';
import { sectionStats } from './section-stats.js';

/** The limits a budget may set, each a whole number from 1. */
export const BUDGET_KEYS = ['docWords', 'docMinutes', 'sectionWords', 'sectionMinutes'];
/** Each limit's rule, as check names it (budget doc-words). */
export const BUDGET_RULES = { docWords: 'doc-words', docMinutes: 'doc-minutes', sectionWords: 'section-words', sectionMinutes: 'section-minutes' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What is wrong with `limits` (named `at`), or null: a map of BUDGET_KEYS to whole numbers from 1. A bad key is pushed onto `where`. */
function limitsWrong(limits, at, also = [], where = []) {
  if (!isMap(limits)) return `"${at}" must be an object such as { "docWords": 3000 }`;
  for (const [key, value] of Object.entries(limits)) {
    if (also.includes(key)) continue;
    if (!BUDGET_KEYS.includes(key)) return where.push(key), `unknown key "${at}.${key}"; the budget keys: ${[...BUDGET_KEYS, ...also].join(', ')}`;
    if (!(Number.isInteger(value) && value >= 1)) return where.push(key), `"${at}.${key}" must be a whole number from 1`;
  }
  return null;
}

/**
 * What is wrong with a budget, or null. `withPaths` takes "paths", a map of folder (from the
 * config's folder, such as "reference/") to its own limits, which win over the budget's for the docs under it.
 * The path, under the budget, to what is wrong is pushed onto `where` (["paths", "reference/", "docWords"]).
 */
export function budgetWrong(budget, withPaths = false, where = []) {
  const wrong = limitsWrong(budget, 'budget', withPaths ? ['paths'] : [], where);
  if (wrong || budget.paths === undefined) return wrong;
  if (!isMap(budget.paths)) return where.push('paths'), '"budget.paths" must be an object such as { "reference/": { "docWords": 10000 } }';
  for (const [folder, limits] of Object.entries(budget.paths)) {
    if (folderOf(folder) === '') return where.push('paths', folder), `"budget.paths" needs a folder name, not "${folder}"`;
    const bad = limitsWrong(limits, `budget.paths.${folder}`, [], where);
    if (bad) return where.splice(0, 0, 'paths', folder), bad;
  }
  return null;
}

// A paths key as a folder prefix: "./reference" and "reference/" are both "reference/".
const folderOf = (key) => {
  const name = key.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  return name === '' || name === '.' ? '' : `${name}/`;
};

/**
 * The limits for `file` under a config's budget: the budget's own, then each paths folder the
 * file is under from `dir` (the config's folder), the deeper folder winning.
 */
export function limitsFor(budget, dir, file) {
  const out = {};
  for (const key of BUDGET_KEYS) if (budget[key] !== undefined) out[key] = budget[key];
  if (!budget.paths) return out;
  let rel;
  try {
    rel = path.relative(dir, path.join(fs.realpathSync(path.dirname(path.resolve(file))), path.basename(file))).split(path.sep).join('/');
  } catch {
    rel = path.relative(dir, path.resolve(file)).split(path.sep).join('/');
  }
  const under = Object.entries(budget.paths)
    .map(([key, limits]) => [folderOf(key), limits])
    .filter(([folder]) => rel.startsWith(folder))
    .sort(([a], [b]) => a.length - b.length);
  for (const [, limits] of under) Object.assign(out, limits);
  return out;
}

const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const UNIT = { docWords: 'words', docMinutes: 'minutes', sectionWords: 'words', sectionMinutes: 'minutes' };
const over = (m) => ({ rule: BUDGET_RULES[m.key], path: m.path, message: `${m.what} ${UNIT[m.key] === 'words' ? `has ${m.n} words` : `takes ${m.n} min to read`}, over the budget of ${m.limit} (${m.key})` });

/**
 * Each limit `limits` sets, measured on `doc`: { key, path, what, n, limit, heading }, the doc's
 * first, then each section's in order. check's problems and stats' percents both come from here.
 */
function measured(doc, limits) {
  const out = [];
  const s = stats(doc);
  for (const key of ['docWords', 'docMinutes']) if (limits[key] !== undefined) out.push({ key, path: '', what: 'the doc', n: s[UNIT[key]], limit: limits[key] });
  if (limits.sectionWords === undefined && limits.sectionMinutes === undefined) return out;
  for (const part of sectionStats(blocksOf(doc))) {
    const what = part.heading === null ? 'the intro' : `the section ${JSON.stringify(part.heading)}`;
    for (const key of ['sectionWords', 'sectionMinutes']) if (limits[key] !== undefined) out.push({ key, path: part.path, what, n: part[UNIT[key]], limit: limits[key], heading: part.heading });
  }
  return out;
}

/** `doc`'s problems over `limits`, as { rule, path, message }: the doc's first, then each section's in order. */
export function overBudget(doc, limits) {
  return measured(doc, limits).filter((m) => m.n > m.limit).map(over);
}

/**
 * How much of `limits` `doc` uses, in whole percents rounded down: { words, minutes, sections },
 * words and minutes null where the limit is unset, sections one { heading, path, words, minutes }
 * per top-level section when sectionWords or sectionMinutes is set, else []. Null when `limits` sets nothing.
 */
export function budgetUse(doc, limits) {
  if (!BUDGET_KEYS.some((key) => limits[key] !== undefined)) return null;
  const use = { words: null, minutes: null, sections: [] };
  const parts = new Map();
  for (const m of measured(doc, limits)) {
    const percent = Math.floor((m.n * 100) / m.limit);
    if (m.heading === undefined) use[UNIT[m.key]] = percent;
    else {
      if (!parts.has(m.path)) parts.set(m.path, { heading: m.heading, path: m.path, words: null, minutes: null });
      parts.get(m.path)[UNIT[m.key]] = percent;
    }
  }
  use.sections = [...parts.values()];
  return use;
}

/** The highest percent in a part of budgetUse's answer ({ words, minutes }), or -1 with none. */
export const peakOf = (part) => Math.max(part.words ?? -1, part.minutes ?? -1);
