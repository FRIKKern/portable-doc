// SPDX-License-Identifier: Apache-2.0
// fromInsomnia reads an Insomnia v4 export (insomnia-import.js): the workspace as the title, request folders as
// nested headings, each request's endpoint, parameters, headers, body and auth type, each environment as a
// table; every auth header, cookie and secret-named value shown as (hidden); cookie jars counted only; a parentId
// cycle left out with a notice; { } < > kept as text; and hostile exports cut by the one work meter in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { UNREACHED, fromInsomnia, insomniaRoot } from './insomnia-import.js';
import { format } from './formats/insomnia.js';

const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'api-endpoint' ? `${b.method} ${b.path}` : b.type === 'code' ? `code ${b.lang ?? ''}: ${b.value}` : words(b.content);
const CUT = "The rest of this export was not read: the import's work budget ran out.";
const exported = (resources) => JSON.stringify({ _type: 'export', __export_format: 4, __export_source: 'insomnia.desktop.app:v2023.5.8', resources });
const WS = { _id: 'wrk_1', _type: 'workspace', name: 'Shop API', description: 'Calls for the shop.' };

const EXPORT = exported([
  WS,
  { _id: 'fld_1', _type: 'request_group', parentId: 'wrk_1', name: 'Items', metaSortKey: -2 },
  { _id: 'req_1', _type: 'request', parentId: 'fld_1', name: 'List items', metaSortKey: 1, method: 'GET', url: '{{ _.base_url }}/items?page=2&api_key=abc123', parameters: [{ name: 'limit', value: '10' }, { name: 'access_token', value: 'tok-1' }, { name: 'sort', value: 'name', disabled: true }], headers: [{ name: 'Accept', value: 'application/json' }, { name: 'Authorization', value: 'Bearer t1' }, { name: 'Cookie', value: 'sid=s1' }], authentication: { type: 'bearer', token: 'b1' } },
  { _id: 'fld_2', _type: 'request_group', parentId: 'fld_1', name: 'Admin', description: 'Staff only.', metaSortKey: 0 },
  { _id: 'req_2', _type: 'request', parentId: 'fld_2', name: 'Add item', description: 'Adds one item.', method: 'post', url: '{{ _.base_url }}/items', body: { mimeType: 'application/json', text: '{"name": "Lamp", "password": "hunter2"}' }, headers: [], authentication: { type: 'basic', username: 'ann', password: 'pw1' } },
  { _id: 'req_3', _type: 'request', parentId: 'wrk_1', name: 'Log in', metaSortKey: -1, method: 'POST', url: 'https://shop.example.com/login', body: { mimeType: 'application/x-www-form-urlencoded', params: [{ name: 'user', value: 'ann' }, { name: 'password', value: 'pw2' }, { name: 'avatar', type: 'file', fileName: '/home/someone/me.png' }] } },
  { _id: 'env_1', _type: 'environment', parentId: 'wrk_1', name: 'Base Environment', data: { base_url: 'https://shop.example.com', TOKEN: 'env-t1', retry: { count: 3, secret: 'env-s1' } } },
  { _id: 'env_2', _type: 'environment', parentId: 'env_1', name: 'Staging', data: { base_url: 'https://staging.example.com', api_key: 'env-k1' } },
  { _id: 'jar_1', _type: 'cookie_jar', parentId: 'wrk_1', name: 'Default Jar', cookies: [{ key: 'sid', value: 'jar-c1' }] },
]);

test('an export with nested folders, three requests, two environments and a cookie jar imports to its sections, every secret hidden', () => {
  const { doc, notices } = fromInsomnia(EXPORT, undefined, { title: 'shop' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Shop API');
  const text = JSON.stringify(doc);
  for (const secret of ['abc123', 'tok-1', 't1', 's1', 'b1', 'hunter2', 'pw1', 'pw2', 'env-t1', 'env-s1', 'env-k1', 'jar-c1', '/home/']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(doc.blocks.map(short), [
    'Calls for the shop.',
    '# Items', '## Admin', 'Staff only.',
    '### Add item', 'Adds one item.', 'POST {{ _.base_url }}/items', 'Body (application/json):', 'code json: {"name": "Lamp", "password": "(hidden)"}', 'Authentication: basic.',
    '## List items', 'GET {{ _.base_url }}/items?page=2&api_key=(hidden)', 'Parameters:', ['Name | Value', 'limit | 10', 'access_token | (hidden)', 'sort | name (off)'], 'Headers:', ['Name | Value', 'Accept | application/json', 'Authorization | (hidden)', 'Cookie | (hidden)'], 'Authentication: bearer.',
    '# Log in', 'POST https://shop.example.com/login', 'Body (application/x-www-form-urlencoded):', ['Name | Value', 'user | ann', 'password | (hidden)', 'avatar | file me.png'],
    '# Environments', '## Base Environment', 'Variables:', ['Name | Value', 'base_url | https://shop.example.com', 'TOKEN | (hidden)', 'retry.count | 3', 'retry.secret | (hidden)'],
    '## Staging', 'Variables:', ['Name | Value', 'base_url | https://staging.example.com', 'api_key | (hidden)'],
    'Not shown: 1 cookie jar.',
  ]);
});

test('a user and password written in a request URL are hidden in its heading and endpoint, as the HAR import does', () => {
  const { doc } = fromInsomnia(exported([WS, { _id: 'r', _type: 'request', parentId: 'wrk_1', method: 'GET', url: 'https://alice:s3cr3t@api.example.com/users?page=1' }]));
  assert.ok(validate(doc).ok);
  assert.equal(JSON.stringify(doc).includes('s3cr3t'), false);
  assert.equal(doc.blocks.find((b) => b.type === 'api-endpoint').path, 'https://(hidden)@api.example.com/users?page=1');
  assert.equal(words(doc.blocks.find((b) => b.type === 'heading').content), 'GET https://(hidden)@api.example.com/users?page=1');
});

test('a parentId cycle is left out with a notice, and { } < > in the text stay text', () => {
  const { doc, notices } = fromInsomnia(exported([WS, { _id: 'a', _type: 'request_group', parentId: 'b', name: 'A' }, { _id: 'b', _type: 'request_group', parentId: 'a', name: 'B' }, { _id: 'r', _type: 'request', parentId: 'a', name: 'R', url: 'x' }, { _id: 'self', _type: 'request_group', parentId: 'self', name: 'Self' }]));
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices.map((n) => n.code), [UNREACHED]);
  assert.equal(short(doc.blocks.at(-1)), 'Left out: 4 requests and folders whose parents lead to no workspace.');
  const odd = fromInsomnia(exported([{ ...WS, description: '' }, { _id: 'r', _type: 'request', parentId: 'wrk_1', name: '<b>{x}</b>', url: 'https://a.example/<i>{y}</i>', headers: [{ name: 'X-Note', value: '<script>{z}</script>' }], body: { mimeType: 'text/html', text: '<p>{{ name }}</p>' } }]));
  assert.deepEqual(odd.notices, []);
  assert.ok(validate(odd.doc).ok);
  assert.deepEqual(odd.doc.blocks.map(short), ['# <b>{x}</b>', 'GET https://a.example/<i>{y}</i>', 'Headers:', ['Name | Value', 'X-Note | <script>{z}</script>'], 'Body (text/html):', 'code html: <p>{{ name }}</p>']);
});

test('a .json is Insomnia only by its root: an Insomnia v4 export is taken, a Postman collection or a v3 export is not', () => {
  assert.equal(formatOf('api.json', format.sample)?.id, 'insomnia');
  const postman = JSON.stringify({ info: { _postman_id: 'p1', name: 'Shop', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: [{ name: 'List', request: { method: 'GET', url: 'https://a.example' } }] });
  assert.notEqual(formatOf('api.json', postman)?.id, 'insomnia');
  assert.equal(insomniaRoot(postman), false);
  assert.equal(insomniaRoot('{"_type": "export", "__export_format": 3, "resources": []}'), false);
  assert.equal(insomniaRoot('{"data": {"_type": "export", "__export_format": 4}}'), false);
  assert.match(fromInsomnia(postman).failure.message, /not an Insomnia v4 export/);
  assert.match(fromInsomnia('not json').failure.message, /not JSON/);
  const { doc, notices } = format.read(format.sample, { name: 'api.json' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.ok(!JSON.stringify(doc).includes('abc'));
});

test('a 10,000-deep folder chain, a 10,000-folder cycle, 50,000 requests and a 5 MB body end with the budget notice, each under 1 s', () => {
  const group = (i, parentId) => ({ _id: `g${i}`, _type: 'request_group', parentId, name: `Folder ${i}` });
  const CASES = {
    deep: exported([WS, ...Array.from({ length: 10_000 }, (_, i) => group(i, i ? `g${i - 1}` : 'wrk_1')), { _id: 'r', _type: 'request', parentId: 'g9999', name: 'Deep', url: 'x' }]),
    cycle: exported([WS, ...Array.from({ length: 10_000 }, (_, i) => group(i, `g${(i + 1) % 10_000}`))]),
    requests: exported([WS, ...Array.from({ length: 50_000 }, (_, i) => ({ _id: `r${i}`, _type: 'request', parentId: 'wrk_1', name: `R${i}`, method: 'GET', url: 'https://a.example/x', headers: [{ name: 'Accept', value: '*/*' }] }))]),
    body: exported([WS, { _id: 'r', _type: 'request', parentId: 'wrk_1', name: 'Big', method: 'POST', url: 'x', body: { mimeType: 'application/json', text: `{"a": "${'y'.repeat(5_000_000)}"}` } }]),
  };
  for (const [name, text] of Object.entries(CASES)) {
    // Enough budget to parse the whole file, so the cut falls inside the reading.
    const { doc, notices } = underBudget(1000, () => fromInsomnia(text, { budget: text.length + 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
  // Under the import's own budget each still ends in time; the deep chain's headings stop at level 6.
  for (const [name, text] of Object.entries(CASES)) assert.ok(validate(underBudget(1000, () => fromInsomnia(text)).doc).ok, name);
  assert.ok(fromInsomnia(CASES.deep).doc.blocks.every((b) => b.type !== 'heading' || b.level <= 6));
});
