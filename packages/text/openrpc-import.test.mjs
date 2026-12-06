// SPDX-License-Identifier: Apache-2.0
// fromOpenRpc reads an OpenRPC 1.x document (openrpc-import.js): info first, servers as a table, a heading per tag
// (else one Methods heading), a heading per method with its params, result and errors tables and its example
// pairings as json code, and each components schema as a heading a $ref links to; an external $ref stays as text
// with a notice, never read or fetched; a .json taken only with an openrpc key of 1.x; and hostile documents cut
// by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { fromOpenRpc, openRpcRoot, REF_EXTERNAL } from './openrpc-import.js';
import { format } from './formats/openrpc.js';

// The doc's blocks in short: a heading as `# text {id}`, a table as its rows of cell words joined by ' | ' (a
// link as [words](href)), a code block as `code:lang value`, anything else as its words.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.value ?? words(n.children ?? []))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}${b.id ? ` {${b.id}}` : ''}` : b.type === 'code' ? `code:${b.lang} ${b.value}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const read = (api) => fromOpenRpc(JSON.stringify(api), undefined, { title: 'api' });
const PARAMS = 'Param | Type | Required | Description';
const RESULT = 'Result | Type | Description';
const ERRORS = 'Code | Message';
const CUT = "The rest of this description was not read: the import's work budget ran out.";

const API = {
  openrpc: '1.2.6',
  info: { title: 'Petstore', version: '1.0.0', description: 'A **pet** store.' },
  servers: [{ name: 'main', url: 'http://localhost:8545', summary: 'Local node' }],
  methods: [
    {
      name: 'list_pets', tags: [{ $ref: '#/components/tags/pets' }], summary: 'List   pets',
      params: [{ name: 'limit', required: false, description: 'How many', schema: { type: 'integer', format: 'int32' } }],
      result: { name: 'pets', description: 'The pets', schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } } },
      examples: [{ name: 'two', params: [{ name: 'limit', value: 2 }], result: { name: 'pets', value: [{ id: 1, name: 'Rex' }] } }],
    },
    {
      name: 'get_pet', tags: [{ name: 'pets' }], description: 'One **pet**.',
      params: [{ $ref: '#/components/contentDescriptors/PetId' }],
      result: { name: 'pet', schema: { $ref: '#/components/schemas/Pet' } },
      errors: [{ code: 404, message: 'No such pet' }, { $ref: '#/components/errors/Busy' }],
    },
    { name: 'rpc.discover', result: { name: 'doc', schema: { type: 'object' } } },
  ],
  components: {
    tags: { pets: { name: 'pets', description: 'Everything about pets.' } },
    contentDescriptors: { PetId: { name: 'id', required: true, schema: { $ref: '#/components/schemas/PetId' }, summary: 'The pet' } },
    errors: { Busy: { code: -32000, message: 'Busy' } },
    schemas: {
      Pet: { type: 'object', required: ['id'], properties: { id: { $ref: '#/components/schemas/PetId' }, name: { type: 'string', description: 'Its name' }, tags: { type: 'array', items: { type: 'string' } } } },
      PetId: { type: 'integer', description: 'A pet id.' },
    },
  },
};

test('an OpenRPC 1.2 document imports to its servers, tag and method headings, tables, links and examples', () => {
  const { doc, notices } = read(API);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Petstore');
  assert.deepEqual(doc.blocks.map(short), [
    'Version 1.0.0',
    'A pet store.',
    ['Name | Address | Description', 'main | http://localhost:8545 | Local node'],
    '# pets',
    'Everything about pets.',
    '## list_pets {list_pets}',
    'List pets',
    [PARAMS, 'limit | integer (int32) | no | How many'],
    [RESULT, 'pets | array of [Pet](#schema-Pet) | The pets'],
    'Example two:',
    'code:json {\n  "params": {\n    "limit": 2\n  },\n  "result": [\n    {\n      "id": 1,\n      "name": "Rex"\n    }\n  ]\n}',
    '## get_pet {get_pet}',
    'One pet.',
    [PARAMS, 'id | [PetId](#schema-PetId) | yes | The pet'],
    [RESULT, 'pet | [Pet](#schema-Pet) | '],
    [ERRORS, '404 | No such pet', '-32000 | Busy'],
    '# Other methods',
    '## rpc.discover {rpc.discover}',
    [RESULT, 'doc | object | '],
    '# Schemas',
    '## Pet {schema-Pet}',
    ['Field | Type | Required | Description', 'id | [PetId](#schema-PetId) | yes | ', 'name | string | no | Its name', 'tags | array of string | no | '],
    '## PetId {schema-PetId}',
    'A pet id.',
    'Type: integer',
  ]);
  // The method name is code in its heading.
  assert.deepEqual(doc.blocks[5].content, [{ type: 'code', value: 'list_pets' }]);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('pets.json', JSON.stringify(API)), { doc, notices });
});

test('with no tags the methods sit under one Methods heading', () => {
  const { doc } = read({ openrpc: '1.0.0', methods: [{ name: 'ping', params: [] }, { name: 'echo', params: [{ name: 'x', schema: { type: ['string', 'null'] } }] }] });
  assert.deepEqual(doc.blocks.map(short), ['# Methods', '## ping {ping}', '## echo {echo}', [PARAMS, 'x | string or null | no | ']]);
});

test('a .json is taken only when its root object has an openrpc key of 1.x', () => {
  const openapi = '{"openapi":"3.0.0","info":{"title":"API","version":"1"},"paths":{}}';
  for (const text of ['{"title":"Doc","blocks":[]}', openapi, '{"openrpc":"2.0.0","methods":[]}', '{"info":{"openrpc":"1.2.6"}}', '[{"openrpc":"1.2.6"}]']) {
    assert.equal(openRpcRoot(text), false, text);
    assert.notEqual(formatOf('doc.json', text)?.id, 'openrpc', text);
  }
  assert.equal(formatOf('doc.json', openapi)?.id, 'openapi');
  assert.equal(formatOf('a.json', '{"info":{},"openrpc":"1.2.6","methods":[]}')?.id, 'openrpc');
  assert.equal(formatOf('a.openrpc', '')?.id, 'openrpc');
  assert.match(fromOpenRpc('not json').failure.message, /not JSON/);
  assert.match(fromOpenRpc('{"openrpc":"2.0"}').failure.message, /not an OpenRPC document/);
});

test('an external $ref stays as text with a notice, and nothing is read or fetched', () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    throw new Error('no fetch');
  };
  try {
    const m = { name: 'm', params: [{ $ref: './params.json#/A' }], result: { name: 'r', schema: { $ref: 'https://example.com/r.json' } } };
    const { doc, notices } = read({ openrpc: '1.2.6', methods: [m] });
    assert.deepEqual(doc.blocks.map(short), ['# Methods', '## m {m}', [PARAMS, './params.json#/A |  |  | '], [RESULT, 'r | https://example.com/r.json | ']]);
    assert.ok(!JSON.stringify(doc).includes('"link"'));
    assert.deepEqual(notices.map((n) => [n.code, n.ref]).sort(), [[REF_EXTERNAL, './params.json#/A'], [REF_EXTERNAL, 'https://example.com/r.json']]);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read({ openrpc: '1.2.6', info: { title: 'A <script>{x}</script>' }, servers: [{ url: 'http://<h>/{x}' }], methods: [{ name: '<m>{}', summary: '{{t}} <u>', params: [{ name: '<b>{y}', summary: 'Use {{ name }} or <i>', schema: { type: 'string' } }], errors: [{ code: 1, message: '<err>{}' }] }] });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'A <script>{x}</script>');
  assert.deepEqual(doc.blocks.map(short), [['Name | Address | Description', ' | http://<h>/{x} | '], '# Methods', '## <m>{} {<m>{}}', '{{t}} <u>', [PARAMS, '<b>{y} | string | no | Use {{ name }} or <i>'], [ERRORS, '1 | <err>{}']]);
});

test('a 10,000-deep schema, a $ref cycle of 50,000 hops and 20,000 methods end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  // 20,000 methods, each one param whose schema is the one given; components as given.
  const api = (schema, components = {}) => ({ openrpc: '1.2.6', methods: Array.from({ length: 20_000 }, (_, i) => ({ name: `m${i}`, params: [{ name: 'p', schema }] })), components });
  const deep = JSON.stringify(api({ $ref: '#/components/schemas/Deep' }, { schemas: { Deep: 'DEEP' } })).replace('"DEEP"', `${'{"type":"object","properties":{"a":'.repeat(n)}{"type":"string"}${'}}'.repeat(n)}`);
  const hops = Object.fromEntries(Array.from({ length: 50_000 }, (_, i) => [`D${i}`, { $ref: `#/components/contentDescriptors/D${(i + 1) % 50_000}` }]));
  const cycle = { ...api({ type: 'string' }, { contentDescriptors: hops }), methods: Array.from({ length: 20_000 }, (_, i) => ({ name: `m${i}`, params: [{ $ref: '#/components/contentDescriptors/D0' }] })) };
  const CASES = { deep, cycle: JSON.stringify(cycle), methods: JSON.stringify(api({ type: 'string' })) };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromOpenRpc(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
  // The cycle stops at the eighth $ref.
  assert.deepEqual(fromOpenRpc(CASES.cycle).doc.blocks.slice(0, 3).map(short), ['# Methods', '## m0 {m0}', [PARAMS, 'D8 (too deep) |  |  | ']]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'pets.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Petstore');
  assert.deepEqual(doc.blocks.map(short), ['Version 1.0', '# Methods', '## list_pets {list_pets}', [PARAMS, 'limit | integer | no | '], [RESULT, 'pets | array of string | ']]);
  assert.deepEqual(format.ends, ['openrpc', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
});
