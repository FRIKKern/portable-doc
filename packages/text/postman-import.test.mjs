// SPDX-License-Identifier: Apache-2.0
// fromPostman reads a Postman v2.1 collection (postman-import.js): the collection as the title, folders as nested
// headings, each request's endpoint, headers, body and auth type, saved responses as examples, variables as
// tables; every auth header, cookie and secret-named value shown as (hidden); scripts counted, never shown; { } < >
// kept as text; a doc's JSON not taken; and hostile collections cut by the one work meter in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { fromPostman, postmanRoot } from './postman-import.js';
import { format } from './formats/postman.js';

const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'api-endpoint' ? `${b.method} ${b.path}${b.params ? ` [${b.params.map((p) => `${p.in} ${p.name}=${p.description ?? ''}`).join(', ')}]` : ''}` : b.type === 'code' ? `code ${b.lang ?? ''}: ${b.value}` : words(b.content);
const CUT = "The rest of this collection was not read: the import's work budget ran out.";
const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
const collection = (item, more = {}, description = 'Calls for the shop.') => JSON.stringify({ info: { _postman_id: 'p1', name: 'Shop API', description, schema: SCHEMA }, item, ...more });

const COLLECTION = collection(
  [
    {
      name: 'Items',
      description: 'Everything about items.',
      variable: [{ key: 'page_size', value: '20' }, { key: 'admin_token', value: 'var-t2' }],
      item: [
        {
          name: 'List items',
          event: [{ listen: 'test', script: { exec: ['pm.test("ok", () => pm.response.to.have.status(200));'] } }],
          request: { method: 'GET', header: [{ key: 'Accept', value: 'application/json' }, { key: 'Authorization', value: 'Bearer t1' }], url: { raw: '{{base_url}}/items?page=2&api_key=abc123', host: ['{{base_url}}'], path: ['items'], query: [{ key: 'page', value: '2' }, { key: 'api_key', value: 'abc123' }, { key: 'sort', value: 'name', disabled: true }] } },
          response: [{ name: 'Two items', code: 200, status: 'OK', _postman_previewlanguage: 'json', body: '[{"id": 1, "token": "r-t1"}, {"id": 2}]' }],
        },
        { name: 'Admin', item: [{ name: 'Add item', request: { method: 'post', description: 'Adds one item.', url: '{{base_url}}/items', body: { mode: 'raw', raw: '{"name": "Lamp", "password": "hunter2"}', options: { raw: { language: 'json' } } }, auth: { type: 'bearer', bearer: [{ key: 'token', value: 'b1' }] } } }] },
      ],
    },
    { name: 'Orders', item: [{ name: 'Log in', request: { method: 'POST', url: 'https://shop.example.com/login', body: { mode: 'urlencoded', urlencoded: [{ key: 'user', value: 'ann' }, { key: 'password', value: 'pw2' }] } } }, { name: 'Upload', request: { method: 'POST', url: 'https://shop.example.com/up', body: { mode: 'formdata', formdata: [{ key: 'note', value: 'hi', type: 'text' }, { key: 'avatar', type: 'file', src: '/home/someone/me.png' }] } } }] },
  ],
  { variable: [{ key: 'base_url', value: 'https://shop.example.com' }, { key: 'SECRET', value: 'var-s1' }], auth: { type: 'apikey', apikey: [{ key: 'value', value: 'auth-k1' }] }, event: [{ listen: 'prerequest', script: { exec: ['console.log("pre")'] } }] },
);

test('a v2.1 collection with two folders, params, a raw JSON body, a form body, a saved response, variables and scripts imports to its sections, every secret hidden', () => {
  const { doc, notices } = fromPostman(COLLECTION, undefined, { title: 'shop' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Shop API');
  const text = JSON.stringify(doc);
  for (const secret of ['abc123', 't1', 'b1', 'hunter2', 'pw2', 'var-t2', 'var-s1', 'auth-k1', 'r-t1', '/home/', 'pm.test', 'console.log']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(doc.blocks.map(short), [
    'Calls for the shop.', 'Authentication: apikey.', 'Variables:', ['Name | Value', 'base_url | https://shop.example.com', 'SECRET | (hidden)'],
    '# Items', 'Everything about items.', 'Variables:', ['Name | Value', 'page_size | 20', 'admin_token | (hidden)'],
    '## List items', 'GET {{base_url}}/items?page=2&api_key=(hidden) [query page=2, query api_key=(hidden), query (off) sort=name]', 'Headers:', ['Name | Value', 'Accept | application/json', 'Authorization | (hidden)'],
    'Example "Two items": 200 OK.', 'code json: [{"id": 1, "token": "(hidden)"}, {"id": 2}]',
    '## Admin', '### Add item', 'Adds one item.', 'POST {{base_url}}/items', 'Body (json):', 'code json: {"name": "Lamp", "password": "(hidden)"}', 'Authentication: bearer.',
    '# Orders', '## Log in', 'POST https://shop.example.com/login', 'Body (urlencoded):', ['Name | Value', 'user | ann', 'password | (hidden)'],
    '## Upload', 'POST https://shop.example.com/up', 'Body (formdata):', ['Name | Value', 'note | hi', 'avatar | file me.png'],
    'Not shown: 2 scripts, never run.',
  ]);
});

test('a secret in an unlabelled raw body, a text-labelled saved response or a variable URL is hidden too', () => {
  const item = [{ name: 'Log in', request: { method: 'POST', url: { raw: '{{base}}/login' }, body: { mode: 'raw', raw: '{"user": "ada", "password": "raw-s3cret"}' } }, response: [{ name: 'OK', code: 200, _postman_previewlanguage: 'text', body: '{"password": "resp-s3cret"}' }] }];
  const out = fromPostman(collection(item, { variable: [{ key: 'db', value: 'postgres://app:var-s3cret@db.example.com/app' }] }));
  const json = JSON.stringify(out.doc);
  for (const secret of ['raw-s3cret', 'resp-s3cret', 'var-s3cret']) assert.ok(!json.includes(secret), secret);
  assert.match(json, /\\"password\\": \\"\(hidden\)\\"/);
  assert.match(json, /postgres:\/\/\(hidden\)@db\.example\.com\/app/);
  assert.match(json, /\\"user\\": \\"ada\\"/);
});

test('a secret key holding an object, array or literal, an escaped key, a form-encoded raw body, a fragment, any URL credentials and a secret the 4 KB cut falls in are hidden', () => {
  const item = [
    { name: 'r', request: { method: 'POST', url: { raw: '{{base}}/x#access_token=frag-s3cret&a=1', query: [{ key: 'db', value: 'jdbc:postgresql://u:query-s3cret@h/db' }] }, header: [{ key: 'X-Up', value: 'DB=postgres://u:header-s3cret@h' }], body: { mode: 'raw', raw: '{"auth": {"user": "a", "pass": "obj-s3cret"}, "api_keys": ["arr-s3cret"], "token": null, "p\\u0061ssword": "esc-s3cret", "name": "ok"}' } }, response: [{ name: 'R', code: 200, _postman_previewlanguage: 'text', body: `${'x'.repeat(4080)}", "token": "cut-s3cret-value"}` }] },
    { name: 'f', request: { method: 'POST', url: { raw: 'h/y' }, body: { mode: 'urlencoded', urlencoded: [{ key: 'dsn', value: '{{proto}}://u:form-s3cret@h' }] } } },
    { name: 'u', request: { method: 'POST', url: { raw: 'h/z' }, body: { mode: 'raw', raw: 'password=raw-form-s3cret&user={{u}}' } } },
  ];
  const json = JSON.stringify(fromPostman(collection(item)).doc);
  for (const secret of ['frag-s3cret', 'query-s3cret', 'header-s3cret', 'obj-s3cret', 'arr-s3cret', 'esc-s3cret', 'cut-s3cret', 'form-s3cret', 'raw-form-s3cret']) assert.ok(!json.includes(secret), secret);
  assert.match(json, /\\"name\\": \\"ok\\"/);
  assert.match(json, /password=\(hidden\)&user=\{\{u\}\}/);
});

test('a raw body of 200,000 ? & # ; or // reads in linear time, and a JSON body keeps its quotes and commas around (hidden)', () => {
  for (const raw of ['?'.repeat(200_000), '&'.repeat(200_000), '//'.repeat(100_000), `{"token":${'['.repeat(100_000)}`]) {
    const item = [{ name: 'r', request: { method: 'POST', url: { raw: 'h' }, body: { mode: 'raw', raw } } }];
    underBudget(1000, () => fromPostman(collection(item)));
  }
  const item = [{ name: 'r', request: { method: 'POST', url: { raw: 'h' }, body: { mode: 'raw', raw: '{"next": "a?token=abc", "page": 2}' } } }];
  assert.match(JSON.stringify(fromPostman(collection(item)).doc), /a\?token=\(hidden\)\\", \\"page\\": 2/);
});

test('{ } < > in the text stay text, and a long saved response is cut at 4 KB', () => {
  const { doc, notices } = fromPostman(collection([{ name: '<b>{x}</b>', request: { url: 'https://a.example/<i>{y}</i>', header: [{ key: 'X-Note', value: '<script>{z}</script>' }], body: { mode: 'raw', raw: '<p>{{ name }}</p>', options: { raw: { language: 'html' } } } }, response: [{ code: 500, body: 'e'.repeat(5000) }] }], {}, ''));
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  const shown = doc.blocks.map(short);
  assert.deepEqual(shown.slice(0, 7), ['# <b>{x}</b>', 'GET https://a.example/<i>{y}</i>', 'Headers:', ['Name | Value', 'X-Note | <script>{z}</script>'], 'Body (html):', 'code html: <p>{{ name }}</p>', 'Example: 500.']);
  assert.equal(doc.blocks[7].value, `${'e'.repeat(4096)}\n...`);
  assert.equal(shown[8], 'Cut at 4 KB of 5000 characters.');
});

test('a .json is Postman only by its info.schema: a collection is taken, a doc, an Insomnia export or a v1 collection is not', () => {
  assert.equal(formatOf('api.json', format.sample)?.id, 'postman');
  assert.equal(formatOf('shop.postman_collection', format.sample)?.id, 'postman');
  const doc = JSON.stringify({ title: 'Packing list', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Pack water.' }] }] });
  assert.equal(postmanRoot(doc), false);
  assert.notEqual(formatOf('doc.json', doc)?.id, 'postman');
  assert.equal(postmanRoot(JSON.stringify({ _type: 'export', __export_format: 4, resources: [] })), false);
  assert.equal(postmanRoot(JSON.stringify({ info: { schema: 'https://schema.getpostman.com/json/collection/v1.0.0/collection.json' }, item: [] })), false);
  assert.equal(postmanRoot(JSON.stringify({ data: { info: { schema: SCHEMA } } })), false);
  assert.equal(postmanRoot(JSON.stringify({ info: { schema: SCHEMA.replace('v2.1.0', 'v2.0.0') }, item: [] })), true);
  assert.match(fromPostman(doc).failure.message, /not a Postman collection/);
  assert.match(fromPostman('not json').failure.message, /not JSON/);
  const read = format.read(format.sample, { name: 'api.json' });
  assert.deepEqual(read.notices, []);
  assert.ok(validate(read.doc).ok);
  assert.ok(!JSON.stringify(read.doc).includes('abc'));
});

test('a 10,000-deep folder tree, 50,000 requests and a 5 MB response body end with the budget notice, each under 1 s', () => {
  const head = `{"info": {"name": "Big", "schema": "${SCHEMA}"}, "item": `;
  const CASES = {
    deep: `${head}${'[{"name": "Folder", "item": '.repeat(10_000)}[{"name": "Deep", "request": "x"}]${'}]'.repeat(10_000)}}`,
    requests: collection(Array.from({ length: 50_000 }, (_, i) => ({ name: `R${i}`, request: { method: 'GET', url: 'https://a.example/x', header: [{ key: 'Accept', value: '*/*' }] } }))),
    body: collection([{ name: 'Big', request: 'https://a.example/x', response: [{ code: 200, body: `{"a": "${'y'.repeat(5_000_000)}"}` }] }]),
  };
  for (const [name, text] of Object.entries(CASES)) {
    // Enough budget to parse the whole file, so the cut falls inside the reading.
    const { doc, notices } = underBudget(1000, () => fromPostman(text, { budget: text.length + 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
  // Under the import's own budget each still ends in time; the deep tree's headings stop at level 6.
  for (const [name, text] of Object.entries(CASES)) {
    const result = underBudget(1000, () => fromPostman(text));
    if (name === 'body') assert.deepEqual(result, {
      doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' },
    });
    else assert.ok(validate(result.doc).ok, name);
  }
  assert.ok(fromPostman(CASES.deep).doc.blocks.every((b) => b.type !== 'heading' || b.level <= 6));
});
