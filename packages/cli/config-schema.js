// SPDX-License-Identifier: Apache-2.0
// The JSON Schema of portable-doc.json, for an editor to complete and check the file as it is
// typed. Its properties come from the reader's own key tables (config.js, budget.js), so a key
// the reader takes and the schema lacks, or the other way round, cannot ship.

import { BUDGET_KEYS } from './budget.js';
import { FORMAT_KEYS, KEYS, LINT_KEYS, LSP_KEYS, ON_SAVE } from './config.js';
import { HEADING_CASES } from './lint-case.js';
import { RULES } from './lint-core.js';

const rules = (what) => ({ type: 'array', description: what, items: { $ref: '#/definitions/rule' } });
const whole = (min, what) => ({ type: 'integer', minimum: min, description: what });

const TOP = {
  lint: { $ref: '#/definitions/lint' },
  exclude: { type: 'array', description: 'Globs, from this file\'s folder, of docs and folders every command skips, such as "drafts/**".', items: { type: 'string', minLength: 1 } },
  format: { $ref: '#/definitions/format' },
  budget: { $ref: '#/definitions/budget' },
  lsp: { $ref: '#/definitions/lsp' },
};
const LINT = {
  ignore: rules('Lint rules left out. Give ignore or only, not both.'),
  only: rules('The only lint rules run. Give ignore or only, not both.'),
  maxWords: whole(20, 'The most words a paragraph may hold before long-paragraph warns.'),
  maxSentenceWords: whole(10, 'The most words a sentence may hold before long-sentence warns.'),
  terms: {
    description: 'The team\'s words: { "e-mail": "email" }, or the path, from this file\'s folder, of a JSON file holding them.',
    anyOf: [{ type: 'string' }, { type: 'object', propertyNames: { pattern: '\\S' }, additionalProperties: { type: 'string', pattern: '\\S' } }],
  },
  headingCase: { enum: HEADING_CASES, description: 'The case heading-case holds headings to.' },
};
const LSP = { onSave: { type: 'array', uniqueItems: true, description: 'What portable-doc lsp does to a doc as it is saved.', items: { enum: ON_SAVE } } };
const FORMAT = { canonical: { type: 'boolean', description: 'format and the LSP write the canonical layout, as format --canonical does.' } };

/** `table`'s keys, each with its shape from `shapes`; a key with no shape is a mistake here, not in the file. */
function properties(table, shapes, where) {
  const out = {};
  for (const key of table) {
    if (!Object.hasOwn(shapes, key)) throw new Error(`config-schema.js: no shape for ${where}${key}`);
    out[key] = shapes[key];
  }
  return out;
}

const closed = (props, description) => ({ type: 'object', description, additionalProperties: false, properties: props });

/** The draft-07 JSON Schema of portable-doc.json, as a plain JSON value. */
export function configSchema() {
  const limits = Object.fromEntries(BUDGET_KEYS.map((key) => [key, whole(1, `The most ${/Words$/.test(key) ? 'words' : 'reading minutes'} ${/^doc/.test(key) ? 'a doc' : 'a top-level section'} may take.`)]));
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'portable-doc.json',
    description: 'A team\'s PortableDoc choices: lint rules and words, the docs every command skips, format\'s layout, check\'s size budgets and what the LSP does on save.',
    type: 'object',
    additionalProperties: false,
    properties: properties(KEYS, TOP, ''),
    definitions: {
      rule: { enum: RULES },
      lint: { ...closed(properties(LINT_KEYS, LINT, 'lint.'), 'lint\'s choices, as its flags give them.'), not: { required: ['ignore', 'only'] } },
      format: closed(properties(FORMAT_KEYS, FORMAT, 'format.'), 'format\'s choices.'),
      lsp: closed(properties(LSP_KEYS, LSP, 'lsp.'), 'portable-doc lsp\'s choices.'),
      limits: closed(limits, 'Size limits, each a whole number from 1.'),
      budget: closed({ ...limits, paths: { type: 'object', description: 'A folder from this file\'s folder, such as "reference/", to its own limits, which win for the docs under it.', propertyNames: { not: { pattern: '^(\\./)*\\.?/*$' } }, additionalProperties: { $ref: '#/definitions/limits' } } }, 'check\'s size budgets.'),
    },
  };
}
