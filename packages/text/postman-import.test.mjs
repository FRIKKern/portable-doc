// SPDX-License-Identifier: Apache-2.0
// fromPostman reads a Postman v2.1 collection (postman-import.js): info as the title and intro, folders as nested
// headings, each request's endpoint with its query params, headers, body and auth type, saved responses as
// examples, variables as tables; every auth header, cookie and secret-named value shown as (hidden); scripts
// counted, never shown; { } < > kept as text; a doc JSON not taken; hostile collections cut by the one work meter
// in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { fromPostman, postmanRoot } from './postman-import.js';
import { format } from './formats/postman.js';

const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'api-endpoint' ? [`${b.method} ${b.path}`, ...(b.params ?? []).map((p) => `${p.name} (${p.in}) ${p.description ?? ''}`.trim())] : b.type === 'code' ? `code ${b.lang ?? ''}: ${b.value}` : words(b.content);
const CUT = "The rest of this collection was not read: the import's work budget ran out.";
const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
const collection = (item, extra = {}) => JSON.stringify({ info: { _postman_id: 'p1', name: 'Shop API', schema: SCHEMA, ...extra.info }, item, ...extra.root });

const COLLECTION = collection(
  [
    {
      name: 'Items',
      description: 'Everything on sale.',
      variable: [{ key: 'page_size', value: '20' }, { key: 'api_secret', value: 'fv-s1' }],
      item: [
        { name: 'List items', event: [{ listen: 'test', script: { exec: ['pm.test("ok", () => pm.response.to.have.status(200));'] } }], request: { method: 'GET', header: [{ key: 'Accept', value: 'application/json' }, { key: 'Authorization', value: 'Bearer t1' }, { key: 'Cookie', value: 'sid=s1' }], url: { raw: '{{base_url}}/items?page=2&api_key=abc123', host: ['{{base_url}}'], path: ['items'], query: [{ key: 'page', value: '2' }, { key: 'api_key', value: 'abc123' }, { key: 'sort', value: 'name', disabled: true }] } }, response: [{ name: 'Two items', code: 200, status: 'OK', _postman_previewlanguage: 'json', body: '[{"id": 1, "token": "r-t1"}]' }] },
      ],
    },
    {
      name: 'Admin',
      auth: { type: 'bearer', bearer: [{ key: 'token', value: 'fa-t1' }] },
      item: [
        { name: 'Add item', request: { method: 'post', description: 'Adds one item.', url: '{{base_url}}/items', body: { mode: 'raw', raw: '{"name": "Lamp", "password": "hunter2"}', options: { raw: { language: 'json' } } } } },
        { name: 'Log in', request: { method: 'POST', url: 'https://shop.example.com/login', auth: { type: 'basic', basic: [{ key: 'password', value: 'pw1' }] }, body: { mode: 'urlencoded', urlencoded: [{ key: 'user', value: 'ann' }, { key: 'password', value: 'pw2' }] } } },
        { name: 'Upload', request: { method: 'PUT', url: 'https://shop.example.com/avatar', body: { mode: 'formdata', formdata: [{ key: 'title', value: 'Me' }, { key: 'avatar', type: 'file', src: '/home/someone/me.png' }] } } },
      ],
    },
  ],
  { info: { description: 'Calls for the **shop**.' }, root: { variable: [{ key: 'base_url', value: 'https://shop.example.com' }, { key: 'TOKEN', value: 'cv-t1' }], event: [{ listen: 'prerequest', script: { exec: ['pm.environment.set("x", 1);'] } }] } },
);

test('a collection with two folders, four requests, a saved response, variables and scripts imports to its sections, every secret hidden', () => {
  const { doc, notices } = fromPostman(COLLECTION, undefined, { title: 'shop' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Shop API');
  const text = JSON.stringify(doc);
  for (const secret of ['abc123', 't1', 's1', 'fv-s1', 'fa-t1', 'r-t1', 'hunter2', 'pw1', 'pw2', 'cv-t1', '/home/', 'pm.test', 'pm.environment']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(doc.blocks.map(short), [
    'Calls for the shop.',
    'Variables:', ['Name | Value', 'base_url | https://shop.example.com', 'TOKEN | (hidden)'],
    '# Items', 'Everything on sale.', 'Variables:', ['Name | Value', 'page_size | 20', 'api_secret | (hidden)'],
    '## List items', ['GET {{base_url}}/items?page=2&api_key=(hidden)', 'page (query) 2', 'api_key (query) (hidden)', 'sort (query (disabled)) name'], 'Headers:', ['Name | Value', 'Accept | application/json', 'Authorization | (hidden)', 'Cookie | (hidden)'],
    'Example response "Two items": 200 OK.', 'code json: [{"id": 1, "token": "(hidden)"}]',
    '# Admin', 'Authentication: bearer.',
    '## Add item', 'Adds one item.', ['POST {{base_url}}/items'], 'Body (json):', 'code json: {"name": "Lamp", "password": "(hidden)"}',
    '## Log in', ['POST https://shop.example.com/login'], 'Body (urlencoded):', ['Name | Value', 'user | ann', 'password | (hidden)'], 'Authentication: basic.',
    '## Upload', ['PUT https://shop.example.com/avatar'], 'Body (formdata):', ['Name | Value', 'title | Me', 'avatar | file me.png'],
    'Not shown: 2 scripts, never run.',
  ]);
});

test('{ } < > in the text stay text, and a long response body is cut at 4 kB', () => {
  const odd = fromPostman(collection([{ name: '<b>{x}</b>', request: { method: 'GET', url: 'https://a.example/<i>{y}</i>', header: [{ key: 'X-Note', value: '<script>{z}</script>' }], body: { mode: 'raw', raw: '<p>{{ name }}</p>', options: { raw: { language: 'html' } } } }, response: [{ name: '<big>', code: 500, body: 'z'.repeat(5000) }] }], { info: { name: '<T>{t}' } }));
  assert.deepEqual(odd.notices, []);
  assert.ok(validate(odd.doc).ok);
  assert.equal(odd.doc.title, '<T>{t}');
  assert.deepEqual(odd.doc.blocks.map(short), ['# <b>{x}</b>', ['GET https://a.example/<i>{y}</i>'], 'Headers:', ['Name | Value', 'X-Note | <script>{z}</script>'], 'Body (html):', 'code html: <p>{{ name }}</p>', 'Example response "<big>": 500.', `code : ${'z'.repeat(4096)}`, 'The body is cut at 4096 of its 5000 characters.']);
});

test('a .json is Postman only by its root: a v2.1 or v2.0 collection is taken, a doc JSON or a v1 collection is not', () => {
  assert.equal(formatOf('api.json', format.sample)?.id, 'postman');
  assert.equal(formatOf('shop.postman_collection', '{}')?.id, 'postman');
  assert.equal(postmanRoot(collection([], { info: { schema: 'https://schema.getpostman.com/json/collection/v2.0.0/collection.json' } })), true);
  const doc = JSON.stringify({ title: 'Notes', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: SCHEMA }] }], info: { name: 'x' } });
  assert.notEqual(formatOf('notes.json', doc)?.id, 'postman');
  assert.equal(postmanRoot(doc), false);
  assert.equal(postmanRoot(JSON.stringify({ schema: SCHEMA, info: { name: 'x' } })), false);
  assert.equal(postmanRoot(JSON.stringify({ data: { info: { schema: SCHEMA } } })), false);
  assert.equal(postmanRoot(collection([], { info: { schema: 'https://schema.getpostman.com/json/collection/v1.0.0/collection.json' } })), false);
  assert.match(fromPostman(doc).failure.message, /not a Postman collection/);
  assert.match(fromPostman('not json').failure.message, /not JSON/);
  const { doc: read, notices } = format.read(format.sample, { name: 'api.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(read).ok);
  assert.ok(!JSON.stringify(read).includes('abc'));
});

test('a 10,000-deep folder tree, 50,000 requests and a 5 MB response body end with the budget notice, each under 1 s', () => {
  const head = `{"info": {"name": "Big", "schema": "${SCHEMA}"}, "item": [`;
  const CASES = {
    deep: `${head}${'{"name": "F", "item": ['.repeat(10_000)}{"name": "R", "request": "x"}${']}'.repeat(10_000)}]}`,
    requests: collection(Array.from({ length: 50_000 }, (_, i) => ({ name: `R${i}`, request: { method: 'GET', url: 'https://a.example/x', header: [{ key: 'Accept', value: '*/*' }] } }))),
    body: collection(Array.from({ length: 2_000 }, (_, i) => ({ name: `R${i}`, request: 'x', response: [{ code: 200, body: 'y'.repeat(i ? 4096 : 5_000_000) }] }))),
  };
  for (const [name, text] of Object.entries(CASES)) {
    // Enough budget to parse the whole file, so the cut falls inside the reading.
    const { doc, notices } = underBudget(1000, () => fromPostman(text, { budget: text.length + 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
  // Under the import's own budget each still ends in time; the deep tree's headings stop at level 6.
  for (const [name, text] of Object.entries(CASES)) assert.ok(validate(underBudget(1000, () => fromPostman(text)).doc).ok, name);
  assert.ok(fromPostman(CASES.deep).doc.blocks.every((b) => b.type !== 'heading' || b.level <= 6));
});
