// SPDX-License-Identifier: Apache-2.0
// The fields MCP tool. tools.js lists this file as the tool fields, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { fieldRows, fieldsSchema, fillFields } from '../../cli/commands/fields.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 275;
export const help = "list a doc's field blocks with their values and JSON Schema, or fill them from checked answers";
export const flow = 'packages/cli/commands/fields.js fieldRows, fieldsSchema, fillFields ─► { fields, schema } or { doc, problems }';
export const readme = "| `fields` | `doc`, `answers?` (an object keyed by field id) | without `answers`, `{ fields: [{ id, type, label, value, required, path }], schema }`, as `portable-doc fields --json` and `--schema` print them: each field block, nested ones too, its id (else a slug of its label, else its type), and a JSON Schema (draft 2020-12) of the answers typed from each block type; with `answers`, `{ doc, problems: [{ field, message }] }`, as `portable-doc fields --set` fills it: `doc` the filled doc, or null when an answer is refused (a wrong type, an unknown key, a select value not among its options, a locked field or a required one left empty, each naming the field) |";

export const schema = {
  annotations: LOCAL,
  description:
    "Read or fill a PortableDoc's field blocks (field-string, field-text, field-number, field-boolean, field-select, field-datetime, field-color, field-slug, field-reference, field-image), the parts that make a doc a form, as portable-doc fields does. " +
    'Without answers, gives { fields: [{ id, type, label, value, required, path }], schema }: each field in document order, keyed by its id, else a slug of its label, else its type (-2, -3 for repeats), and a JSON Schema (draft 2020-12) with one property per field typed from its block type (an enum for a select, format date-time, a #rrggbb pattern for a color, the slug pattern for a slug), its label as title, required when the block has required: true. ' +
    'With answers, an object keyed by field id, gives { doc, problems: [{ field, message }] }: each answer checked against that schema and filled in; doc is the filled doc when no answer is refused, else null, and the doc sent is left as it is.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      answers: { type: 'object', description: 'The values to fill in, keyed by field id, such as { "owner": "Ann", "boats": 2 }' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { doc } = args;
  checkDoc(doc, size);
  if (!Object.hasOwn(args, 'answers')) return result({ fields: fieldRows(doc), schema: fieldsSchema(doc) }, false, 'fields');
  if (!isMap(args.answers)) throw bad('answers must be an object keyed by field id');
  return result(fillFields(doc, args.answers), false, 'fields');
}
