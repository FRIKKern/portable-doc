// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's strict reader, alone: nothing Node-only, so the playground checks a pasted
// config with the same rules and messages the CLI uses. config.js finds and reads the file.

import { budgetWrong } from './budget.js';
import { HEADING_CASES } from './lint-case.js';
import { RULES } from './lint-core.js';
import { termsWrong } from './lint-terms.js';
import { shown } from './shown.js';
import { UsageError } from './usage-error.js';

const KEYS = ['lint', 'exclude', 'format', 'budget', 'lsp'];
const ON_SAVE = ['format', 'toc', 'fix'];
const LINT_KEYS = ['ignore', 'only', 'maxWords', 'maxSentenceWords', 'terms', 'headingCase'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s !== '');

/**
 * A portable-doc.json already parsed, `data`, checked as readConfig checks the file: { lint, exclude, format, budget, lsp },
 * or a UsageError starting `name: `. A lint.terms path goes to `readTerms(path)`, which gives the words parsed;
 * with no `readTerms` (the playground) lint.terms must be the words.
 */
export function parseConfig(data, name = 'config', readTerms = null) {
  const bad = (what) => new UsageError(`${name}: ${what}`);
  if (!isMap(data)) throw bad('must be an object such as { "lint": { "ignore": [] }, "exclude": [] }');
  for (const key of Object.keys(data)) if (!KEYS.includes(key)) throw bad(`unknown key "${shown(key)}"; the keys: ${KEYS.join(', ')}`);
  const lint = data.lint ?? {};
  if (!isMap(lint)) throw bad('"lint" must be an object');
  for (const key of Object.keys(lint)) if (!LINT_KEYS.includes(key)) throw bad(`unknown key "lint.${shown(key)}"; the lint keys: ${LINT_KEYS.join(', ')}`);
  for (const key of ['ignore', 'only']) {
    if (lint[key] === undefined) continue;
    if (!strings(lint[key])) throw bad(`"lint.${key}" must be a list of rule names`);
    for (const rule of lint[key]) if (!RULES.includes(rule)) throw bad(`unknown rule "${shown(rule)}" in lint.${key}; the rules: ${RULES.join(', ')}`);
  }
  if (lint.ignore !== undefined && lint.only !== undefined) throw bad('give lint.ignore or lint.only, not both');
  if (lint.maxWords !== undefined && !(Number.isInteger(lint.maxWords) && lint.maxWords >= 20)) throw bad('"lint.maxWords" must be a whole number from 20');
  if (lint.maxSentenceWords !== undefined && !(Number.isInteger(lint.maxSentenceWords) && lint.maxSentenceWords >= 10)) throw bad('"lint.maxSentenceWords" must be a whole number from 10');
  if (lint.headingCase !== undefined && !HEADING_CASES.includes(lint.headingCase)) throw bad('"lint.headingCase" must be "sentence" or "title"');
  if (lint.terms !== undefined) {
    let terms = lint.terms;
    if (typeof terms === 'string' && readTerms) {
      try {
        terms = readTerms(terms);
      } catch (error) {
        throw bad(`lint.terms file ${shown(lint.terms)} cannot be read as JSON (${error.message})`);
      }
    }
    const wrong = termsWrong(terms);
    if (wrong) throw bad(shown(`"lint.terms" ${wrong}`));
    data = { ...data, lint: { ...lint, terms } };
  }
  const format = data.format ?? {};
  if (!isMap(format)) throw bad('"format" must be an object such as { "canonical": true }');
  for (const key of Object.keys(format)) if (key !== 'canonical') throw bad(`unknown key "format.${shown(key)}"; the format keys: canonical`);
  if (format.canonical !== undefined && typeof format.canonical !== 'boolean') throw bad('"format.canonical" must be true or false');
  const budget = data.budget ?? null;
  const budgetBad = budget === null ? null : budgetWrong(budget, true);
  if (budgetBad) throw bad(shown(budgetBad));
  const lsp = data.lsp ?? {};
  if (!isMap(lsp)) throw bad('"lsp" must be an object such as { "onSave": ["format"] }');
  for (const key of Object.keys(lsp)) if (key !== 'onSave') throw bad(`unknown key "lsp.${shown(key)}"; the lsp keys: onSave`);
  if (lsp.onSave !== undefined && !(Array.isArray(lsp.onSave) && lsp.onSave.every((s) => ON_SAVE.includes(s)) && new Set(lsp.onSave).size === lsp.onSave.length)) {
    throw bad(`"lsp.onSave" must be a list of ${ON_SAVE.map((s) => `"${s}"`).join(', ')}, each at most once`);
  }
  const exclude = data.exclude ?? [];
  if (!strings(exclude)) throw bad('"exclude" must be a list of globs, such as ["drafts/**"]');
  return { lint: data.lint ?? lint, exclude, format, budget, lsp };
}
