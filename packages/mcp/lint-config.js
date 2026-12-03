// SPDX-License-Identifier: Apache-2.0
// The lint and check tools' config: an object shaped like portable-doc.json, checked by the CLI's
// own reader (a wrong key or value is InvalidParams with its message), turned into the separate
// arguments those tools take. A separate argument given beside it wins, as a CLI flag wins over the file.

import { BUDGET_KEYS } from '../cli/budget.js';
import { parseConfig } from '../cli/config.js';
import { offRules } from '../cli/lint-severity.js';
import { UsageError } from '../cli/shared.js';
import { bad } from './tool-kit.js';

// portable-doc.json's lint keys, each as the argument the lint tool takes.
const ARGUMENTS = { maxWords: 'max_words', maxSentenceWords: 'max_sentence_words', terms: 'terms', headingCase: 'heading_case' };

/** Where withConfig puts config's lint.severity, a key no argument can be, for the tools to give each lint row its severity. */
export const SEVERITY = Symbol('lint.severity');

/** The config argument's schema; `budget` when the tool applies the budget too. */
export function configSchema(budget) {
  return {
    type: 'object',
    description:
      'a portable-doc.json as an object, such as { "lint": { "ignore": ["long-paragraph"], "terms": { "e-mail": "email" } } }, applied as the CLI applies the file: ' +
      `lint.ignore, lint.only, lint.maxWords, lint.maxSentenceWords, lint.terms (the words, not a file), lint.headingCase and lint.severity (a rule to error, warning or off: each lint row gets its severity, an off rule is left out)${budget ? ', and budget' : ''}; ` +
      `exclude and format are checked and left alone${budget ? ', and so is budget.paths, as one doc has no folder' : ', and so is budget'}. ` +
      'An unknown key or a wrong value is InvalidParams with the reader\'s own message. A separate argument given beside it wins: ignore or only replaces both of its rule lists',
  };
}

/**
 * `args` with `args.config` turned into the separate arguments, those already given winning; `budget`
 * says whether config.budget's limits become the budget argument. Without config, `args` as it is.
 */
export function withConfig(args, budget = false) {
  if (!Object.hasOwn(args, 'config')) return args;
  let config;
  try {
    config = parseConfig(args.config, 'config');
  } catch (error) {
    if (error instanceof UsageError) throw bad(error.message);
    throw error;
  }
  const out = { ...args };
  delete out.config;
  const { lint } = config;
  if (!Object.hasOwn(args, 'ignore') && !Object.hasOwn(args, 'only')) {
    if (lint.ignore !== undefined) out.ignore = lint.ignore;
    if (lint.only !== undefined) out.only = lint.only;
  }
  // A rule lint.severity sets off is left out as ignore leaves it, whichever list is in effect.
  const off = offRules(lint.severity);
  if (off.length && out.only !== undefined) out.only = out.only.filter((r) => !off.includes(r));
  else if (off.length) out.ignore = [...(out.ignore ?? []), ...off];
  if (lint.severity !== undefined) out[SEVERITY] = lint.severity;
  for (const [key, argument] of Object.entries(ARGUMENTS)) if (lint[key] !== undefined && !Object.hasOwn(args, argument)) out[argument] = lint[key];
  if (budget && config.budget && !Object.hasOwn(args, 'budget')) out.budget = Object.fromEntries(BUDGET_KEYS.filter((k) => config.budget[k] !== undefined).map((k) => [k, config.budget[k]]));
  return out;
}
