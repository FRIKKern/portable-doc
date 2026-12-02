// SPDX-License-Identifier: Apache-2.0
// `portable-doc schema --config`: a draft-07 JSON Schema for portable-doc.json, so an editor completes its keys
// and flags a typo as it is typed. Built from the reader's own key tables (config.js, budget.js), so the two
// cannot drift: a key the reader takes with no entry here throws, and an entry it does not take is left out.

import { BUDGET_KEYS } from './budget.js';
import { FORMAT_KEYS, KEYS, LINT_KEYS } from './config.js';
import { HEADING_CASES } from './lint-case.js';
import { RULES } from './lint-core.js';

const rules = (what) => ({ type: 'array', description: what, items: { enum: RULES } });
const whole = (from, what) => ({ type: 'integer', minimum: from, description: what });

const LINT = {
  ignore: rules('Lint rules to leave out; not with only. The --ignore flag replaces it.'),
  only: rules('The only lint rules to run; not with ignore. The --only flag replaces it.'),
  maxWords: whole(20, 'The most words a paragraph may hold before long-paragraph warns.'),
  maxSentenceWords: whole(10, 'The most words a sentence may hold before long-sentence warns.'),
  terms: {
    description: 'The team\'s words, each word to avoid mapped to the one to use, or the path of a JSON file holding them, from this file\'s folder.',
    anyOf: [{ type: 'string', minLength: 1 }, { type: 'object', additionalProperties: { type: 'string', minLength: 1 } }],
  },
  headingCase: { enum: HEADING_CASES, description: 'The case heading-case holds headings to.' },
};

const FORMAT = { canonical: { type: 'boolean', description: 'Format and the language server write canonical JSON (format --canonical).' } };

const LIMITS = {
  docWords: 'The most words a doc may hold.',
  docMinutes: 'The most reading minutes a doc may take.',
  sectionWords: 'The most words a top-level section may hold.',
  sectionMinutes: 'The most reading minutes a top-level section may take.',
};

/** An object schema with one property per key of `keys`, each from `defs`; a key with no def throws. */
function object(keys, defs, what, extra = {}) {
  const properties = {};
  for (const key of keys) {
    if (!Object.hasOwn(defs, key)) throw new Error(`config-schema.js has no schema for the key "${key}"`);
    properties[key] = defs[key];
  }
  return { type: 'object', description: what, properties: { ...properties, ...extra }, additionalProperties: false };
}

const limits = (what, extra) => object(BUDGET_KEYS, Object.fromEntries(Object.entries(LIMITS).map(([k, d]) => [k, whole(1, d)])), what, extra);

/** The JSON Schema for portable-doc.json, as a plain JSON value. */
export function configSchema() {
  const lint = object(LINT_KEYS, LINT, 'Lint\'s choices, as the lint flags give them.');
  lint.not = { required: ['ignore', 'only'] };
  const top = {
    lint,
    exclude: { type: 'array', description: 'Globs, from this file\'s folder, of files and folders the commands that walk folders leave out.', items: { type: 'string', minLength: 1 } },
    format: object(FORMAT_KEYS, FORMAT, 'Format\'s choices.'),
    budget: limits('Check\'s size limits, each a whole number from 1.', {
      paths: { type: 'object', description: 'A folder, from this file\'s folder, mapped to its own limits, which win over the budget\'s for the docs under it.', additionalProperties: limits('The limits for the docs under this folder.') },
    }),
  };
  const what = 'A team\'s PortableDoc choices, read from the nearest portable-doc.json up to the git root.';
  return { $schema: 'http://json-schema.org/draft-07/schema#', title: 'portable-doc.json', ...object(KEYS, top, what) };
}
