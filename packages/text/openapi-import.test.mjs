// SPDX-License-Identifier: Apache-2.0
// fromOpenApi reads an OpenAPI 3 description (openapi-import.js): tags and operations as headings, their
// parameters, request body and responses as tables and examples as code; a $ref is followed only inside
// the file, a cycle shown by its name, an external one noticed and never read or fetched; JSON that is not
// OpenAPI 3 is not claimed; and hostile descriptions end on the import's work meter well under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { TEXT_READS, formatOf, isOpenApi } from '../cli/import-formats.js';
import { IMPORT_WORK } from './import-work.js';
import { fromOpenApi, readMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const c = (value) => ({ type: 'code', value });
const cells = (...words) => words.map((w) => (w ? [t(w)] : []));
const head = (...words) => words.map((w) => [t(w)]);
const heading = (level, words, id) => ({ type: 'heading', level, content: [t(words)], ...(id ? { id } : {}) });

// Runs `read` with a fetch that records every call, and fails when there was one.
function noFetch(read) {
  const was = globalThis.fetch;
  const asked = [];
  globalThis.fetch = (url) => {
    asked.push(String(url));
    return Promise.reject(new Error('fetched'));
  };
  try {
    return read();
  } finally {
    globalThis.fetch = was;
    assert.deepEqual(asked, []);
  }
}

const SPEC = {
  openapi: '3.0.3',
  info: { title: 'Pet store', version: '1.2.0', description: 'Pets for everyone.' },
  servers: [{ url: 'https://api.example.com/v1', description: 'Production' }],
  tags: [{ name: 'pets', description: 'Everything about pets.' }, { name: 'store' }],
  paths: {
    '/pets/{petId}': {
      parameters: [{ name: 'petId', in: 'path', required: true, description: 'The pet id.', schema: { type: 'integer', format: 'int64' } }],
      get: {
        tags: ['pets'],
        summary: 'Get a pet',
        operationId: 'getPet',
        parameters: [{ name: 'fields', in: 'query', description: 'Fields to return.', schema: { type: 'array', items: { type: 'string' } } }],
        responses: {
          200: { description: 'The pet', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' }, example: { id: 1, name: 'Rex' } } } },
          404: { description: 'No such pet' },
        },
      },
    },
    '/pets': {
      post: {
        tags: ['pets'],
        operationId: 'addPet',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } },
        responses: { 201: { description: 'Added' } },
      },
    },
    '/orders': { get: { tags: ['store'], summary: 'List orders', responses: { 200: { description: 'The orders' } } } },
  },
  components: {
    schemas: {
      Pet: { type: 'object', required: ['name'], properties: { id: { type: 'integer', format: 'int64' }, name: { type: 'string', description: 'Its name.' }, tag: { $ref: '#/components/schemas/Tag' } } },
      Tag: { type: 'string' },
    },
  },
};

test('two tags, three operations, path and query parameters, a $ref request body, responses and an example import as a reference doc', () => {
  const text = JSON.stringify(SPEC);
  const { doc, notices } = noFetch(() => fromOpenApi(text));
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Pet store');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Version '), c('1.2.0')] },
    ...readMarkdown('Pets for everyone.').blocks,
    { type: 'paragraph', content: [t('Servers:')] },
    { type: 'list', ordered: false, items: [[c('https://api.example.com/v1'), t(' Production')]] },
    heading(2, 'pets'),
    ...readMarkdown('Everything about pets.').blocks,
    heading(3, 'Get a pet', 'getPet'),
    { type: 'code', lang: 'http', value: 'GET /pets/{petId}' },
    heading(4, 'Parameters'),
    {
      type: 'table',
      head: head('Name', 'In', 'Required', 'Type', 'Description'),
      rows: [cells('petId', 'path', 'yes', 'integer (int64)', 'The pet id.'), cells('fields', 'query', 'no', 'array of string', 'Fields to return.')],
    },
    heading(4, 'Responses'),
    { type: 'table', head: head('Status', 'Description', 'Media type'), rows: [cells('200', 'The pet', 'application/json'), cells('404', 'No such pet', '')] },
    { type: 'paragraph', content: [t('Example (200, application/json)')] },
    { type: 'code', lang: 'json', value: JSON.stringify({ id: 1, name: 'Rex' }, null, 2) },
    heading(3, 'POST /pets', 'addPet'),
    { type: 'code', lang: 'http', value: 'POST /pets' },
    heading(4, 'Request body'),
    { type: 'paragraph', content: [c('application/json'), t(', required'), t(': '), c('Pet')] },
    {
      type: 'table',
      head: head('Property', 'Type', 'Required', 'Description'),
      rows: [cells('id', 'integer (int64)', 'no', ''), cells('name', 'string', 'yes', 'Its name.'), cells('tag', 'Tag', 'no', '')],
    },
    heading(4, 'Responses'),
    { type: 'table', head: head('Status', 'Description', 'Media type'), rows: [cells('201', 'Added', '')] },
    heading(2, 'store'),
    heading(3, 'List orders'),
    { type: 'code', lang: 'http', value: 'GET /orders' },
    heading(4, 'Responses'),
    { type: 'table', head: head('Status', 'Description', 'Media type'), rows: [cells('200', 'The orders', '')] },
  ]);
  // import reads a .json file whose root is OpenAPI 3 by this row, as MCP import and convert --from openapi do.
  assert.equal(formatOf('api.json', text, TEXT_READS)?.id, 'openapi');
  assert.deepEqual(importText('api.json', text).doc, doc);
});

test('a $ref cycle shows its name, and a schema that takes itself in is read once', () => {
  const body = (name) => ({ content: { 'application/json': { schema: { $ref: `#/components/schemas/${name}` } } } });
  const spec = {
    openapi: '3.1.0',
    info: { title: 'Loop' },
    paths: { '/a': { post: { requestBody: body('A'), responses: { 204: { description: 'Done' } } } }, '/n': { put: { requestBody: body('Node'), responses: {} } } },
    components: {
      schemas: {
        A: { $ref: '#/components/schemas/B' },
        B: { $ref: '#/components/schemas/A' },
        Node: { type: 'object', properties: { next: { $ref: '#/components/schemas/Node' } }, allOf: [{ $ref: '#/components/schemas/Node' }] },
      },
    },
  };
  const { doc, notices } = fromOpenApi(JSON.stringify(spec));
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.slice(0, 4), [heading(2, 'POST /a'), { type: 'code', lang: 'http', value: 'POST /a' }, heading(3, 'Request body'), { type: 'paragraph', content: [c('application/json'), t(': '), c('A')] }]);
  const tables = doc.blocks.filter((b) => b.type === 'table');
  assert.deepEqual(tables.at(-1).rows, [cells('next', 'Node', 'no', '')]);
});

test('an external $ref is kept as its text with one notice each, and nothing is read or fetched', () => {
  const spec = {
    openapi: '3.0.0',
    info: { title: 'Outside' },
    paths: {
      '/b': {
        get: {
          parameters: [{ name: 'q', in: 'query', schema: { $ref: './common.json#/Q' } }, { $ref: 'https://example.com/params.json#/Page' }],
          responses: { 200: { description: 'Ok' }, 400: { $ref: 'errors.json#/Bad' }, 500: { $ref: 'errors.json#/Bad' } },
        },
      },
    },
  };
  const { doc, notices } = noFetch(() => fromOpenApi(JSON.stringify(spec)));
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices.map((n) => [n.code, n.ref]), [
    ['openapi_ref_external', 'https://example.com/params.json#/Page'],
    ['openapi_ref_external', './common.json#/Q'],
    ['openapi_ref_external', 'errors.json#/Bad'],
  ]);
  const [params, responses] = doc.blocks.filter((b) => b.type === 'table');
  assert.deepEqual(params.rows, [cells('q', 'query', 'no', './common.json#/Q', ''), cells('https://example.com/params.json#/Page', '', '', '', '')]);
  assert.deepEqual(responses.rows, [cells('200', 'Ok', ''), cells('400', 'errors.json#/Bad', ''), cells('500', 'errors.json#/Bad', '')]);
  // The importer has no way to read a file or an address: it imports no Node module and calls no fetch.
  const source = fs.readFileSync(new URL('./openapi-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:|\bfetch\(|\brequire\(|\bimport\(/);
});

test('JSON that is not an OpenAPI 3 description is not claimed', () => {
  const others = [
    '{"swagger": "2.0", "info": {"title": "Old"}, "paths": {}}',
    '{"openapi": "2.5.0", "paths": {}}',
    '{"blocks": [{"type": "paragraph", "content": [{"type": "text", "value": "openapi: 3.0"}]}]}',
    '{"spec": {"openapi": "3.0.0"}}',
    '[{"openapi": "3.0.0"}]',
    '{"openapi": "3.0.0", "info": ',
  ];
  for (const text of others) {
    assert.equal(isOpenApi(text), false, text);
    assert.equal(formatOf('api.json', text, TEXT_READS), undefined, text);
    assert.equal(fromOpenApi(text).failure.kind, 'openapi', text);
  }
  assert.ok(isOpenApi('\uFEFF {"info": {}, "openapi": "3.1.0"}'));
});

test('hostile descriptions end on the work meter under 1 s: 50,000 operations, a $ref cycle, schemas nested 10,000 levels, a $ref fan-out', () => {
  // Nested 10,000 levels, written as text: properties in properties, allOf in allOf, and an example.
  const deep = `${'{"type":"object","properties":{"a":'.repeat(10_000)}{"type":"string"}${'}}'.repeat(10_000)}`;
  const allOf = `${'{"allOf":['.repeat(10_000)}{"type":"string"}${']}'.repeat(10_000)}`;
  const value = `${'{"a":'.repeat(10_000)}1${'}'.repeat(10_000)}`;
  // F0 takes F1 in twice, F1 takes F2 twice, … : read naively, 2^40 schemas.
  const fan = Array.from({ length: 40 }, (_, i) => `"F${i}":{"properties":{"x${i}":{"type":"string"}},"allOf":[{"$ref":"#/components/schemas/F${i + 1}"},{"$ref":"#/components/schemas/F${i + 1}"}]}`).join(',');
  const bodies = ['A', 'Deep', 'All', 'F0'];
  // Each operation's request body is a $ref to one of four, so the text stays small and the work is in the reading.
  const requestBodies = bodies.map((b) => `"${b}":{"description":"Pets **here**.","content":{"application/json":{"schema":{"$ref":"#/components/schemas/${b}"},"examples":{"e":{"$ref":"#/components/examples/Deep"}}}}}`).join(',');
  const paths = Array.from({ length: 50_000 }, (_, i) => `"/p${i}":{"post":{"requestBody":{"$ref":"#/components/requestBodies/${bodies[i % 4]}"},"responses":{"200":{"description":"ok"}}}}`).join(',');
  const text = `{"openapi":"3.0.3","info":{"title":"Hostile"},"components":{"schemas":{"A":{"$ref":"#/components/schemas/B"},"B":{"$ref":"#/components/schemas/A"},"Deep":${deep},"All":${allOf},${fan}},"examples":{"Deep":{"value":${value}}},"requestBodies":{${requestBodies}}},"paths":{${paths}}}`;
  const read = noFetch(() => underBudget(1000, () => fromOpenApi(text)));
  assert.ok(validate(read.doc).ok);
  assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
  assert.equal(read.notices.at(-1).rule, 'budget');
  // The operations (or paths) past the budget are named in the last paragraph.
  assert.match(read.doc.blocks.at(-1).content[0].value, /\/p49999$/);
  // A smaller budget cuts sooner, the same way.
  const small = underBudget(1000, () => fromOpenApi(text, { budget: text.length + 1_500_000 }));
  assert.equal(small.notices.at(-1).rule, 'budget');
  assert.ok(small.doc.blocks.length < read.doc.blocks.length);
});
