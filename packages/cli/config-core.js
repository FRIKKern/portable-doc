// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's strict reading, apart from finding and reading files (config.js does that),
// so the playground's Settings panel bundles the very rules the CLI holds a config to.

import { budgetWrong } from './budget-core.js';
import { HEADING_CASES } from './lint-case.js';
import { RULES } from './lint-core.js';
import { termsWrong } from './lint-terms.js';

export const KEYS = ['lint', 'exclude', 'format', 'budget'];
export const LINT_KEYS = ['ignore', 'only', 'maxWords', 'maxSentenceWords', 'terms', 'headingCase'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s !== '');

/**
 * A portable-doc.json's text read strictly: { lint, exclude, format, budget } as readConfig gives them, lint.terms as
 * the words. Bad JSON, an unknown key or rule, or a wrong value throws `bad(what)`. `readTerms(name)` gives the
 * parsed words of a file a string lint.terms names, or throws; `show` escapes what a message quotes.
 */
export function parseConfig(text, { bad, show = String, readTerms }) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw bad(`cannot be read as JSON (${error.message})`);
  }
  if (!isMap(data)) throw bad('must be an object such as { "lint": { "ignore": [] }, "exclude": [] }');
  for (const key of Object.keys(data)) if (!KEYS.includes(key)) throw bad(`unknown key "${show(key)}"; the keys: ${KEYS.join(', ')}`);
  const lint = data.lint ?? {};
  if (!isMap(lint)) throw bad('"lint" must be an object');
  for (const key of Object.keys(lint)) if (!LINT_KEYS.includes(key)) throw bad(`unknown key "lint.${show(key)}"; the lint keys: ${LINT_KEYS.join(', ')}`);
  for (const key of ['ignore', 'only']) {
    if (lint[key] === undefined) continue;
    if (!strings(lint[key])) throw bad(`"lint.${key}" must be a list of rule names`);
    for (const rule of lint[key]) if (!RULES.includes(rule)) throw bad(`unknown rule "${show(rule)}" in lint.${key}; the rules: ${RULES.join(', ')}`);
  }
  if (lint.ignore !== undefined && lint.only !== undefined) throw bad('give lint.ignore or lint.only, not both');
  if (lint.maxWords !== undefined && !(Number.isInteger(lint.maxWords) && lint.maxWords >= 20)) throw bad('"lint.maxWords" must be a whole number from 20');
  if (lint.maxSentenceWords !== undefined && !(Number.isInteger(lint.maxSentenceWords) && lint.maxSentenceWords >= 10)) throw bad('"lint.maxSentenceWords" must be a whole number from 10');
  if (lint.headingCase !== undefined && !HEADING_CASES.includes(lint.headingCase)) throw bad('"lint.headingCase" must be "sentence" or "title"');
  if (lint.terms !== undefined) {
    let terms = lint.terms;
    if (typeof terms === 'string') {
      try {
        terms = readTerms(terms);
      } catch (error) {
        throw bad(`lint.terms file ${show(lint.terms)} cannot be read as JSON (${error.message})`);
      }
    }
    const wrong = termsWrong(terms);
    if (wrong) throw bad(show(`"lint.terms" ${wrong}`));
    data.lint = { ...lint, terms };
  }
  const format = data.format ?? {};
  if (!isMap(format)) throw bad('"format" must be an object such as { "canonical": true }');
  for (const key of Object.keys(format)) if (key !== 'canonical') throw bad(`unknown key "format.${show(key)}"; the format keys: canonical`);
  if (format.canonical !== undefined && typeof format.canonical !== 'boolean') throw bad('"format.canonical" must be true or false');
  const budget = data.budget ?? null;
  const budgetBad = budget === null ? null : budgetWrong(budget, true);
  if (budgetBad) throw bad(show(budgetBad));
  const exclude = data.exclude ?? [];
  if (!strings(exclude)) throw bad('"exclude" must be a list of globs, such as ["drafts/**"]');
  return { lint: data.lint ?? lint, exclude, format, budget };
}
