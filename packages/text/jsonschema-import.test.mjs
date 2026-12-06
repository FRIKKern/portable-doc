// SPDX-License-Identifier: Apache-2.0
// fromJsonSchema reads a JSON Schema (jsonschema-import.js): the title and description, a fields table with dotted
// names for nested objects, oneOf/anyOf/allOf as lists, examples as json code and each $defs or definitions entry
// as its own heading and table, a $ref to one a link; an external $ref stays as text with a notice, never read or
// fetched; a .json taken only with a $schema naming json-schema.org; and hostile schemas cut by the import's one
// work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { format } from './formats/jsonschema.js';
import { fromJsonSchema, jsonSchemaRoot, REF_EXTERNAL } from './jsonschema-import.js';

// The doc's blocks in short: a heading as `# text {id}`, a link as `[words](href)`, a table as its rows of cell
// words joined by ' | ', a list as `- item` lines, a code block as `code:lang value`.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}${b.id ? ` {${b.id}}` : ''}` : b.type === 'code' ? `code:${b.lang} ${b.value}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);
const read = (schema) => fromJsonSchema(JSON.stringify(schema), undefined, { title: 'schema' });
const HEAD = 'Name | Type | Required | Default | Allowed | Description';

const ORDER = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Order',
  description: 'One **order**.',
  type: 'object',
  required: ['id', 'ship'],
  properties: {
    id: { type: 'string', format: 'uuid', description: 'Its id' },
    status: { type: 'string', enum: ['new', 'paid'], default: 'new' },
    buyer: { $ref: '#/$defs/Person' },
    ship: { type: 'object', required: ['city'], properties: { city: { type: 'string' }, geo: { type: 'object', properties: { lat: { type: 'number', const: 0 } } } } },
    lines: { type: 'array', items: { $ref: '#/$defs/Line' }, description: 'What was bought' },
  },
  oneOf: [{ $ref: '#/$defs/Person' }, { title: 'Guest', description: 'No account' }],
  examples: [{ id: 'a1', ship: { city: 'Oslo' } }],
  $defs: {
    Person: { description: 'Who buys.', type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
    Line: { type: 'object', properties: { qty: { type: 'integer', default: 1 }, sku: { type: ['string', 'null'] } } },
  },
};

test('a draft 2020-12 schema with nested objects, required fields, enums, defaults, a oneOf and two $defs imports to its sections, tables and links', () => {
  const { doc, notices } = read(ORDER);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Order');
  assert.deepEqual(doc.blocks.map(short), [
    'One order.',
    [
      HEAD,
      'id | string (uuid) | yes |  |  | Its id',
      'status | string | no | new | new, paid | ',
      'buyer | [Person](#def-Person) | no |  |  | ',
      'ship | object | yes |  |  | ',
      'ship.city | string | yes |  |  | ',
      'ship.geo | object | no |  |  | ',
      'ship.geo.lat | number | no |  | 0 | ',
      'lines | array of [Line](#def-Line) | no |  |  | What was bought',
    ],
    'One of:',
    ['- [Person](#def-Person)', '- Guest — No account'],
    'Example:',
    'code:json {\n  "id": "a1",\n  "ship": {\n    "city": "Oslo"\n  }\n}',
    '# Person {def-Person}',
    'Who buys.',
    [HEAD, 'name | string | yes |  |  | '],
    '# Line {def-Line}',
    [HEAD, 'qty | integer | no | 1 |  | ', 'sku | string or null | no |  |  | '],
  ]);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('order.json', JSON.stringify(ORDER)), { doc, notices });
});

test('a draft-07 schema with definitions imports its sections too, a $ref to one a link, a $ref-only definition as Same as', () => {
  const schema = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    properties: { home: { $ref: '#/definitions/Address' }, work: { $ref: '#/definitions/Office' }, tags: { type: 'array', items: { type: 'string' } } },
    anyOf: [{ required: ['home'] }, { type: 'null' }],
    definitions: { Address: { type: 'object', properties: { street: { type: 'string', description: 'The   street' } } }, Office: { $ref: '#/definitions/Address' }, Zip: { type: 'string', pattern: '^[0-9]{4}$', default: '0150' } },
  };
  const { doc, notices } = read(schema);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'schema');
  assert.deepEqual(doc.blocks.map(short), [
    [HEAD, 'home | [Address](#def-Address) | no |  |  | ', 'work | [Office](#def-Office) | no |  |  | ', 'tags | array of string | no |  |  | '],
    'Any of:',
    ['- any', '- null'],
    '# Address {def-Address}',
    [HEAD, 'street | string | no |  |  | The street'],
    '# Office {def-Office}',
    'Same as [Address](#def-Address)',
    '# Zip {def-Zip}',
    'Type: string. Default: 0150',
  ]);
});

test('a .json is taken only when its root object has a $schema naming json-schema.org', () => {
  const doc = JSON.stringify({ title: 'Doc', blocks: [] });
  for (const text of [doc, '{"$schema":"https://example.com/doc.schema.json","title":"Doc","blocks":[]}', '{"meta":{"$schema":"https://json-schema.org/draft/2020-12/schema"}}', '[{"$schema":"https://json-schema.org/draft-07/schema#"}]', '{"title":"https://json-schema.org/x"}']) {
    assert.equal(jsonSchemaRoot(text), false, text);
    assert.equal(formatOf('doc.json', text), undefined, text);
  }
  assert.equal(formatOf('a.json', '{"title":"A","$schema":"http://json-schema.org/draft-07/schema#"}')?.id, 'jsonschema');
  assert.equal(formatOf('a.jsonschema', '')?.id, 'jsonschema');
  assert.match(fromJsonSchema('not json').failure.message, /not JSON/);
  assert.match(fromJsonSchema('[1]').failure.message, /not a JSON Schema/);
});

test('an external $ref stays as text with a notice, and nothing is read or fetched', () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    throw new Error('no fetch');
  };
  try {
    const { doc, notices } = read({ type: 'object', properties: { a: { $ref: 'https://example.com/a.json' }, b: { $ref: './b.json#/$defs/B' }, c: { $ref: '#/properties/a' } } });
    assert.deepEqual(doc.blocks.map(short), [[HEAD, 'a | https://example.com/a.json | no |  |  | ', 'b | ./b.json#/$defs/B | no |  |  | ', 'c | a | no |  |  | ']]);
    assert.ok(!JSON.stringify(doc).includes('"link"'));
    assert.deepEqual(notices.map((n) => [n.code, n.ref]), [[REF_EXTERNAL, 'https://example.com/a.json'], [REF_EXTERNAL, './b.json#/$defs/B']]);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read({ title: 'A <script>{x}</script>', properties: { '<b>{y}': { type: 'string', description: 'Use {{ name }} or <i>' , enum: ['<a>', '{}'] } }, $defs: { '<T>': { type: 'string' } } });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'A <script>{x}</script>');
  assert.deepEqual(doc.blocks.map(short), [[HEAD, '<b>{y} | string | no |  | <a>, {} | Use {{ name }} or <i>'], '# <T> {def--T-}', 'Type: string']);
});

test('a 10,000-deep properties chain, a $ref cycle of 50,000 hops and 20,000 $defs entries end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const defs = (count, make) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`D${i}`, make(i)]));
  const many = defs(20_000, () => ({ type: 'object', properties: { a: { type: 'string' } } }));
  const deep = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', properties: 'DEEP', $defs: many }).replace('"DEEP"', `{"a":${'{"type":"object","properties":{"a":'.repeat(n)}{"type":"string"}${'}}'.repeat(n)}}`);
  const CASES = {
    deep,
    cycle: JSON.stringify({ $ref: '#/$defs/D0', $defs: defs(50_000, (i) => ({ $ref: `#/$defs/D${(i + 1) % 50_000}` })) }),
    defs: JSON.stringify({ title: 'Many', $defs: many }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromJsonSchema(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this schema was not read: the import's work budget ran out.", name);
  }
  // The chain's table stops at six levels.
  assert.deepEqual(fromJsonSchema(deep).doc.blocks[0].rows.map((r) => words(r[0])), ['a', 'a.a', 'a.a.a', 'a.a.a.a', 'a.a.a.a.a', 'a.a.a.a.a.a']);
  assert.deepEqual(fromJsonSchema(CASES.cycle).doc.blocks.slice(0, 2).map(short), ['Same as [D0](#def-D0)', '# D0 {def-D0}']);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'pet.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Pet');
  assert.deepEqual(doc.blocks.map(short), [[HEAD, 'name | string | yes |  |  | Its name', 'kind |  | no | cat | cat, dog | ']]);
  assert.deepEqual(format.ends, ['jsonschema', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
});
