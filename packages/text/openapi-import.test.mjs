// SPDX-License-Identifier: Apache-2.0
// fromOpenApi reads an OpenAPI 3 description (openapi-import.js): a heading per tag and per operation with its
// api-endpoint block, Request body and Responses tables and examples as json code; $refs followed inside the
// file only, a cycle shown by name; an external $ref a notice, never read or fetched; a .json taken only with an
// openapi key of 3.x; and hostile descriptions cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { apiEndpointProblems } from '../cli/lint-api-endpoint.js';
import { fromOpenApi, openApiRoot, REF_EXTERNAL } from './openapi-import.js';

const API = {
  openapi: '3.0.3',
  info: { title: 'Pet Store', version: '1.0.0', description: 'Sell **pets**.' },
  servers: [{ url: 'https://api.example.com/v1', description: 'Live' }],
  tags: [{ name: 'pets', description: 'Every pet.' }, { name: 'stores' }],
  paths: {
    '/pets/{petId}': {
      parameters: [{ $ref: '#/components/parameters/PetId' }],
      get: {
        tags: ['pets'], summary: 'Get a pet', operationId: 'getPet',
        responses: { 200: { description: 'The pet', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' }, example: { id: 1, name: 'Rex' } } } }, 404: { description: 'No such pet' } },
      },
    },
    '/pets': { post: { tags: ['pets'], operationId: 'addPet', description: 'Adds one.', parameters: [{ name: 'dry', in: 'query', schema: { type: 'boolean' } }], requestBody: { $ref: '#/components/requestBodies/NewPet' }, responses: { 201: { description: 'Made' } } } },
    '/stores': { get: { tags: ['stores'], summary: 'List stores', responses: { 200: { description: 'Stores' } } } },
  },
  components: {
    parameters: { PetId: { name: 'petId', in: 'path', required: true, schema: { type: 'integer', format: 'int64' }, description: 'The pet.' } },
    schemas: { Pet: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: 'Its name' }, tags: { type: 'array', items: { type: 'string' } }, owner: { $ref: '#/components/schemas/Owner' } } } },
    requestBodies: { NewPet: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } } },
  },
};

// The doc's blocks in short: a heading as `#.. text {id}`, a code block as its value, a table as its rows of cell words,
// an api-endpoint as `api METHOD path` and a row per param.
const words = (cell) => cell.map((n) => n.value ?? n.children?.map((c) => c.value).join('') ?? '').join('');
const param = (p) => [p.name, p.in, p.required === true ? 'yes' : p.required === false ? 'no' : '', p.type, p.description].map((x) => x ?? '').join(' | ');
const short = (b) =>
  b.type === 'api-endpoint' ? [`api ${b.method} ${b.path}`, ...(b.params ?? []).map(param)] : b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}${b.id ? ` {${b.id}}` : ''}` : b.type === 'code' ? `code${b.lang ? `:${b.lang}` : ''} ${b.value}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);
const read = (api, limits) => fromOpenApi(JSON.stringify(api), limits, { title: 'api' });

test('a description with two tags, three operations, parameters, a $ref request body, two responses and an example imports to its headings, tables and code', () => {
  const { doc, notices } = read(API);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Pet Store');
  assert.deepEqual(doc.blocks.map(short), [
    'Version 1.0.0',
    'Sell pets.',
    'Servers:',
    ['- https://api.example.com/v1 — Live'],
    '# pets',
    'Every pet.',
    '## Get a pet {getPet}',
    ['api GET /pets/{petId}', 'petId | path | yes | integer (int64) | The pet.'],
    ['Status | Description | Media type', '200 | The pet | application/json', '404 | No such pet | '],
    'Response 200 example:',
    'code:json {\n  "id": 1,\n  "name": "Rex"\n}',
    '## POST /pets {addPet}',
    'Adds one.',
    ['api POST /pets', 'dry | query | no | boolean | '],
    'Request body (required): application/json',
    ['Name | Type | Required | Description', 'name | string | yes | Its name', 'tags | array of string | no | ', 'owner | Owner | no | '],
    ['Status | Description | Media type', '201 | Made | '],
    '# stores',
    '## List stores',
    ['api GET /stores'],
    ['Status | Description | Media type', '200 | Stores | '],
  ]);
  // Servers are text, never links; the same through import's table, by the .json's root.
  assert.ok(!JSON.stringify(doc).includes('"link"'));
  assert.deepEqual(importText('api.json', JSON.stringify(API)), { doc, notices });
});

test('an operation imports as an api-endpoint block: the path item\'s params merged, the operation\'s winning, and api-endpoint-params finds no problem', () => {
  const api = {
    openapi: '3.1.0',
    info: { title: 'Orgs' },
    paths: {
      '/orgs/{orgId}/users': {
        parameters: [{ $ref: '#/components/parameters/OrgId' }, { name: 'limit', in: 'query', schema: { type: 'string' }, description: 'Replaced.' }],
        get: {
          summary: 'List users',
          parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' }, description: 'The most to return,\n  at **most** 100.' }, { name: 'X-Trace', in: 'header', schema: { $ref: '#/components/schemas/TraceId' }, description: 'A trace id.' }],
          responses: { 200: { description: 'The users', content: { 'application/json': { schema: { type: 'array' } } } } },
        },
        post: {
          summary: 'Add a user',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string', description: 'Their email' } } } } } },
          responses: { 201: { description: 'Made' } },
        },
      },
    },
    components: { parameters: { OrgId: { name: 'orgId', in: 'path', required: true, schema: { type: 'string' }, description: 'The org.' } }, schemas: { TraceId: { type: 'string' } } },
  };
  const { doc, notices } = read(api);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks[1], {
    type: 'api-endpoint',
    method: 'GET',
    path: '/orgs/{orgId}/users',
    params: [
      { name: 'orgId', in: 'path', required: true, type: 'string', description: 'The org.' },
      { name: 'limit', in: 'query', required: false, type: 'integer', description: 'The most to return, at **most** 100.' },
      { name: 'X-Trace', in: 'header', required: false, type: 'TraceId', description: 'A trace id.' },
    ],
  });
  assert.deepEqual(doc.blocks.map(short).slice(2), [
    ['Status | Description | Media type', '200 | The users | application/json'],
    '# Add a user',
    ['api POST /orgs/{orgId}/users', 'orgId | path | yes | string | The org.', 'limit | query | no | string | Replaced.'],
    'Request body (required): application/json',
    ['Name | Type | Required | Description', 'email | string | yes | Their email'],
    ['Status | Description | Media type', '201 | Made | '],
  ]);
  assert.equal(doc.blocks.some((b) => b.type === 'code'), false);
  assert.deepEqual(apiEndpointProblems(doc.blocks.map((b, i) => [`/blocks/${i}`, b])), []);
});

test('a $ref cycle and a chain past 8 show the name they stopped at; an untagged operation goes last', () => {
  const chain = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`B${i}`, { $ref: `#/components/requestBodies/B${i + 1}` }]));
  const api = {
    openapi: '3.1.0', info: { title: 'Loops' }, tags: [{ name: 'loops' }],
    paths: { '/a': { post: { tags: ['loops'], summary: 'Cycle', requestBody: { $ref: '#/components/requestBodies/A' } }, put: { summary: 'Chain', requestBody: { $ref: '#/components/requestBodies/B0' } } } },
    components: { requestBodies: { A: { $ref: '#/components/requestBodies/B' }, B: { $ref: '#/components/requestBodies/A' }, ...chain } },
  };
  const { doc } = read(api);
  assert.deepEqual(doc.blocks.map(short), ['# loops', '## Cycle', ['api POST /a'], 'Request body: A (cycle)', '# Other operations', '## Chain', ['api PUT /a'], 'Request body: B8 (too deep)']);
});

test('an external $ref stays as text with a notice, and nothing is read or fetched', () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    throw new Error('no fetch');
  };
  try {
    const api = { openapi: '3.0.0', info: { title: 'Ext' }, paths: { '/x': { get: { summary: 'X', parameters: [{ $ref: 'https://example.com/params.json#/Limit' }, { $ref: './common.json#/Page' }] } } } };
    const { doc, notices } = read(api);
    assert.deepEqual(doc.blocks.map(short).at(-1), ['api GET /x', 'https://example.com/params.json#/Limit |  |  |  | ', './common.json#/Page |  |  |  | ']);
    assert.deepEqual(notices.map((n) => [n.code, n.ref]), [[REF_EXTERNAL, 'https://example.com/params.json#/Limit'], [REF_EXTERNAL, './common.json#/Page']]);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);
});

test('a .json is taken only when its root object has an openapi key of 3.x', () => {
  const doc = JSON.stringify({ title: 'Doc', blocks: [] });
  for (const text of [doc, '{"swagger":"2.0","info":{}}', '{"openapi":"2.0"}', '{"info":{"openapi":"3.0.0"}}', '[{"openapi":"3.0.0"}]']) {
    assert.equal(openApiRoot(text), false, text);
    assert.equal(formatOf('api.json', text), undefined, text);
  }
  assert.equal(formatOf('api.json', '{"info":{"title":"A"},"openapi":"3.1.0"}')?.id, 'openapi');
  assert.equal(formatOf('api.openapi', '')?.id, 'openapi');
  assert.match(fromOpenApi('{"swagger":"2.0"}').failure.message, /not an OpenAPI 3 description/);
  assert.match(fromOpenApi('not json').failure.message, /not JSON/);
});

test('a $ref cycle, 50,000 operations, a schema and an example nested 10,000 deep and a $ref fan-out end with the budget notice, each under 1 s', () => {
  // 60,000 small operations: past the default budget whatever comes before them.
  const filler = Object.fromEntries(Array.from({ length: 60_000 }, (_, i) => [`/p${i}`, { get: { summary: `Op ${i}`, operationId: `op${i}`, responses: { 200: { description: 'ok' } } } }]));
  const api = (paths, components = {}) => JSON.stringify({ openapi: '3.0.0', info: { title: 'Hostile' }, paths: { ...paths, ...filler }, components });
  const n = 10_000;
  const deepSchema = `${'{"type":"object","properties":{"a":'.repeat(n)}{"type":"string"}${'}}'.repeat(n)}`;
  const deepExample = `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`;
  const nested = api({ '/deep': { post: { requestBody: { content: { 'application/json': { schema: 'SCHEMA', example: 'EXAMPLE' } } } } } }).replace('"SCHEMA"', deepSchema).replace('"EXAMPLE"', deepExample);
  // Each schema L<i> holds two $refs to L<i+1>: followed whole, 2^30 schemas.
  const laughs = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`L${i}`, { type: 'object', properties: { a: { $ref: `#/components/schemas/L${i + 1}` }, b: { $ref: `#/components/schemas/L${i + 1}` } } }]));
  const CASES = {
    cycle: api(Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`/c${i}`, { get: { requestBody: { $ref: '#/components/requestBodies/A' } } }])), { requestBodies: { A: { $ref: '#/components/requestBodies/B' }, B: { $ref: '#/components/requestBodies/A' } } }),
    operations: api({}),
    nested,
    fanout: api(Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`/f${i}`, { get: { parameters: Array(20).fill({ $ref: '#/components/parameters/P' }), requestBody: { $ref: '#/components/requestBodies/R' } } }])), {
      parameters: { P: { name: 'p', in: 'query', description: 'w '.repeat(50_000) } },
      schemas: { ...laughs, S: { $ref: '#/components/schemas/S' } },
      requestBodies: { R: { content: { 'application/json': { schema: { $ref: '#/components/schemas/L0' }, examples: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`e${i}`, { $ref: '#/components/examples/Big' }])) } } } },
      examples: { Big: { value: Array(20_000).fill({ a: 1 }) } },
    }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromOpenApi(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this description was not read: the import's work budget ran out.", name);
  }
  // The nested schema's one level is its table; the nested example is named, not shown.
  const deep = fromOpenApi(nested).doc.blocks.map(short);
  assert.deepEqual(deep.slice(0, 5), ['# POST /deep', ['api POST /deep'], 'Request body: application/json', ['Name | Type | Required | Description', 'a | object | no | '], 'Request example:']);
  assert.equal(deep[5], 'Not shown: this example is more than 64 layers deep.');
});
