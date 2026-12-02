// SPDX-License-Identifier: Apache-2.0
// The JSON Schema of portable-doc.json, built from the reader's own key tables (config.js and
// budget.js), so an editor completes and flags the keys the reader takes and no other.

import { BUDGET_KEYS } from './budget.js';
import { FORMAT_KEYS, KEYS, LINT_KEYS } from './config.js';
import { HEADING_CASES } from './lint-case.js';
import { RULES } from './lint-core.js';

/** `keys` as schema properties, each its shape from `shapes`; a key with no shape is a bug here, not in the file. */
function pick(keys, shapes) {
  return Object.fromEntries(keys.map((key) => {
    if (!Object.hasOwn(shapes, key)) throw new Error(`config-schema.js has no shape for "${key}"`);
    return [key, shapes[key]];
  }));
}

const object = (description, properties, more = {}) => ({ description, type: 'object', properties, additionalProperties: false, ...more });
const limits = (more = {}) => object('Size limits, as check reads them.', { ...pick(BUDGET_KEYS, Object.fromEntries(BUDGET_KEYS.map((key) => [key, { type: 'integer', minimum: 1 }]))), ...more });
const rules = (description) => ({ description, type: 'array', items: { $ref: '#/definitions/rule' } });

const LINT = {
  ignore: rules('The lint rules left out.'),
  only: rules('The only lint rules run.'),
  maxWords: { description: 'The words a paragraph may hold before long-paragraph flags it.', type: 'integer', minimum: 20 },
  maxSentenceWords: { description: 'The words a sentence may hold before long-sentence flags it.', type: 'integer', minimum: 10 },
  terms: {
    description: 'The team\'s words, such as { "e-mail": "email" }, or the path, from this file\'s folder, of a JSON file holding them.',
    anyOf: [{ type: 'string' }, { type: 'object', additionalProperties: { type: 'string', minLength: 1 } }],
  },
  headingCase: { description: 'The case heading-case holds headings to.', enum: HEADING_CASES },
};

/** The schema as a plain JSON value. */
export function configSchema() {
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'portable-doc.json',
    ...object('A team\'s PortableDoc choices: lint rules and terms, folders to skip, format and size budgets.', pick(KEYS, {
      lint: object('Lint\'s choices, used where no flag gives one.', pick(LINT_KEYS, LINT), { not: { required: ['ignore', 'only'] } }),
      exclude: { description: 'Globs, from this file\'s folder, of the files and folders the commands skip.', type: 'array', items: { type: 'string', minLength: 1 } },
      format: object('Format\'s choices.', pick(FORMAT_KEYS, { canonical: { description: 'Lay docs out with canonical key order.', type: 'boolean' } })),
      budget: limits({ paths: { description: 'Folders, from this file\'s folder, each with its own limits.', type: 'object', additionalProperties: { $ref: '#/definitions/limits' } } }),
    })),
    definitions: { rule: { enum: RULES }, limits: limits() },
  };
}
