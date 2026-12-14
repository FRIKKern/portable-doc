// SPDX-License-Identifier: Apache-2.0
// A JSON Schema in JSON: a .json file only when its root object has a $schema naming json-schema.org, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromJsonSchema, jsonSchemaRoot } from '../jsonschema-import.js';

export const format = {
  order: 246,
  id: 'jsonschema',
  name: 'JSON Schema',
  // Its own ending first, which convert --from jsonschema names its input by; a .json file only by its root.
  ends: ['jsonschema', 'json'],
  root: (text, end) => end === 'jsonschema' || jsonSchemaRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromJsonSchema(text, limits, { title: stem(name) }),
  help: `A JSON Schema (a .json whose root has a $schema naming json-schema.org; convert --from jsonschema) imports as a
reference doc: its title and description (Markdown) first; its properties as a fields table (name, type, required,
default, allowed values, description), nested objects' as dotted names; oneOf, anyOf and allOf as lists; examples as
json code; and each $defs or definitions entry as a heading with its own table, a $ref to one a link to it.
Any other $ref stays as text; one that leaves the file gets a notice and is never read or fetched.`,
  sample: '{"$schema": "https://json-schema.org/draft/2020-12/schema", "title": "Pet", "type": "object", "required": ["name"], "properties": {"name": {"type": "string", "description": "Its name"}, "kind": {"enum": ["cat", "dog"], "default": "cat"}}}',
};
