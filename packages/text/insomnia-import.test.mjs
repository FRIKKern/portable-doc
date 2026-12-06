// SPDX-License-Identifier: Apache-2.0
// fromInsomnia reads an Insomnia v4 export (insomnia-import.js): the workspace as the title, a heading per
// request folder nested by parentId, a heading per request with an api-endpoint block, its parameters, headers
// and body, environments as tables, secret values hidden; a parentId cycle left out with a notice; a .json taken
// only with _type "export" and __export_format 4; and hostile exports cut by the import's one work meter in
// under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { fromInsomnia, insomniaRoot, PARENT_CYCLE } from './insomnia-import.js';
import { format } from './formats/insomnia.js';

// The doc's blocks in short: a heading as `# text`, an api-endpoint as `endpoint METHOD path`, a table as its
// rows of cell words joined by ' | ', a code block as `code:lang value`, anything else as its words.
const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? n.content ?? [])).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'api-endpoint' ? `endpoint ${b.method} ${b.path}` : b.type === 'code' ? `code:${b.lang ?? ''} ${b.value}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const exported = (resources) => ({ _type: 'export', __export_format: 4, __export_source: 'insomnia.desktop.app:v8.6.1', resources });
const read = (resources) => fromInsomnia(JSON.stringify(exported(resources)), undefined, { title: 'calls' });
const CUT = "The rest of this export was not read: the import's work budget ran out.";

const SHOP = [
  { _id: 'wrk_1', _type: 'workspace', name: 'Shop API', description: 'Calls for the **shop**.' },
  { _id: 'req_form', _type: 'request', parentId: 'wrk_1', metaSortKey: -5, name: 'Log in', method: 'POST', url: '{{ _.base_url }}/login', body: { mimeType: 'multipart/form-data', params: [{ name: 'username', value: 'ada' }, { name: 'password', value: 'hunter2' }, { name: 'avatar', type: 'file', fileName: '/home/ada/avatar.png' }] } },
  { _id: 'fld_users', _type: 'request_group', parentId: 'wrk_1', metaSortKey: -10, name: 'Users' },
  { _id: 'fld_admin', _type: 'request_group', parentId: 'fld_users', metaSortKey: -1, name: 'Admin', description: 'Needs an admin.' },
  {
    _id: 'req_list', _type: 'request', parentId: 'fld_users', metaSortKey: -2, name: 'List users', method: 'get', url: '{{ _.base_url }}/users?token=abc&page=1',
    parameters: [{ name: 'page', value: '1' }, { name: 'api_key', value: 'k-123' }, { name: 'debug', value: 'true', disabled: true }],
    headers: [{ name: 'Authorization', value: 'Bearer s3cret' }, { name: 'Accept', value: 'application/json' }, { name: 'Cookie', value: 'sid=1' }],
  },
  { _id: 'req_create', _type: 'request', parentId: 'fld_admin', name: 'Create user', method: 'POST', url: '{{ _.base_url }}/users', body: { mimeType: 'application/json', text: '{"name": "Ada", "password": "pw-2"}' }, authentication: { type: 'bearer', token: 'tok-1' } },
  { _id: 'env_base', _type: 'environment', parentId: 'wrk_1', name: 'Base Environment', data: { base_url: 'https://shop.example.com', API_TOKEN: 'tok-2', db: { host: 'localhost', password: 'pw' }, retries: 3 } },
  { _id: 'env_prod', _type: 'environment', parentId: 'env_base', name: 'Production', data: { base_url: 'https://prod.example.com' } },
  { _id: 'jar_1', _type: 'cookie_jar', parentId: 'wrk_1', name: 'Default Jar', cookies: [{ key: 'sid', value: 'jar-secret' }] },
  { _id: 'spc_1', _type: 'api_spec', parentId: 'wrk_1', fileName: 'Shop', contents: 'openapi: 3.0.0' },
  { _id: 'uts_1', _type: 'unit_test_suite', parentId: 'wrk_1', name: 'Smoke' },
];

test('an export imports to its folders, requests with endpoint, tables and body, environments, and hidden secrets', () => {
  const { doc, notices } = read(SHOP);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Shop API');
  assert.deepEqual(doc.blocks.map(short), [
    'Calls for the shop.',
    '# Users',
    '## List users',
    'endpoint GET {{ _.base_url }}/users?token=(hidden)&page=1',
    ['Parameter | Value', 'page | 1', 'api_key | (hidden)', 'debug (disabled) | true'],
    ['Header | Value', 'Authorization | (hidden)', 'Accept | application/json', 'Cookie | (hidden)'],
    '## Admin',
    'Needs an admin.',
    '### Create user',
    'endpoint POST {{ _.base_url }}/users',
    'Body: application/json',
    'code:json {"name": "Ada", "password": "(hidden)"}',
    'Authentication: bearer',
    '# Log in',
    'endpoint POST {{ _.base_url }}/login',
    'Body: multipart/form-data',
    ['Field | Value', 'username | ada', 'password | (hidden)', 'avatar | file /home/ada/avatar.png (not read)'],
    '# Environments',
    'Base Environment',
    ['Name | Value', 'base_url | https://shop.example.com', 'API_TOKEN | (hidden)', 'db.host | localhost', 'db.password | (hidden)', 'retries | 3'],
    'Production (over Base Environment)',
    ['Name | Value', 'base_url | https://prod.example.com'],
  ]);
  // No secret, cookie jar, spec or test reaches the doc.
  for (const secret of ['k-123', 's3cret', 'sid=1', 'hunter2', 'tok-1', 'tok-2', '"pw"', 'pw-2', 'jar-secret', 'openapi', 'Smoke']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('shop.json', JSON.stringify(exported(SHOP))), { doc, notices });
});

test('a parentId cycle is left out with a notice', () => {
  const { doc, notices } = read([
    { _id: 'wrk', _type: 'workspace', name: 'W' },
    { _id: 'a', _type: 'request_group', parentId: 'b', name: 'A' },
    { _id: 'b', _type: 'request_group', parentId: 'a', name: 'B' },
    { _id: 'r', _type: 'request', parentId: 'a', name: 'Lost', url: 'https://x.example.com' },
    { _id: 's', _type: 'request', parentId: 'wrk', name: 'Kept', url: 'https://y.example.com' },
  ]);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['# Kept', 'endpoint GET https://y.example.com']);
  assert.deepEqual(notices.map((n) => [n.code, n.count]), [[PARENT_CYCLE, 3]]);
});

test('a .json is taken only when its root has _type "export" and __export_format 4: never a Postman collection', () => {
  const postman = JSON.stringify({ info: { _postman_id: '1', name: 'Pets', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: [{ name: 'List', request: { method: 'GET', url: 'https://x.example.com' } }] });
  for (const text of [postman, '{"title":"Doc","blocks":[]}', '{"_type":"export","__export_format":3,"resources":[]}', '{"_type":"export","__export_format":"4"}', '{"a":{"_type":"export","__export_format":4}}', '[{"_type":"export","__export_format":4}]']) {
    assert.equal(insomniaRoot(text), false, text);
    assert.notEqual(formatOf('calls.json', text)?.id, 'insomnia', text);
  }
  assert.equal(formatOf('calls.json', '{"__export_format": 4, "_type": "export", "resources": []}')?.id, 'insomnia');
  assert.match(fromInsomnia(postman).failure.message, /not an Insomnia export/);
  assert.match(fromInsomnia('not json').failure.message, /not JSON/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read([
    { _id: 'w', _type: 'workspace', name: 'A <script>{x}</script>' },
    { _id: 'r', _type: 'request', parentId: 'w', name: '{{t}} <u>', url: '{{ _.base }}/<x>', headers: [{ name: '<h>', value: '<b>{y}</b>' }], body: { mimeType: 'text/plain', text: '{% raw %}<p>' } },
    { _id: 'e', _type: 'environment', parentId: 'w', name: '<env>', data: { '{k}': '{{ _.a }} <i>' } },
  ]);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'A <script>{x}</script>');
  assert.deepEqual(doc.blocks.map(short), ['# {{t}} <u>', 'endpoint GET {{ _.base }}/<x>', ['Header | Value', '<h> | <b>{y}</b>'], 'Body: text/plain', 'code: {% raw %}<p>', '# Environments', '<env>', ['Name | Value', '{k} | {{ _.a }} <i>']]);
});

test('a 10,000-deep parentId chain, a parentId cycle, 50,000 requests and a 5 MB body end under 1 s each', () => {
  const n = 10_000;
  const w = { _id: 'w', _type: 'workspace', name: 'W' };
  const chain = [w, ...Array.from({ length: n }, (_, i) => ({ _id: `g${i}`, _type: 'request_group', parentId: i ? `g${i - 1}` : 'w', name: `G${i}` })), { _id: 'r', _type: 'request', parentId: `g${n - 1}`, name: 'Deep', url: 'https://x.example.com' }];
  const cycle = [w, ...Array.from({ length: n }, (_, i) => ({ _id: `g${i}`, _type: 'request_group', parentId: `g${(i + 1) % n}`, name: `G${i}` }))];
  const many = [w, ...Array.from({ length: 50_000 }, (_, i) => ({ _id: `r${i}`, _type: 'request', parentId: 'w', name: `R${i}`, url: `https://x.example.com/${i}`, headers: [{ name: 'Accept', value: 'text/plain' }] }))];
  const big = [w, { _id: 'r', _type: 'request', parentId: 'w', name: 'Big', method: 'POST', url: 'https://x.example.com', body: { mimeType: 'application/json', text: `"${'x'.repeat(5_000_000)}"` } }];
  const run = (resources) => {
    const text = JSON.stringify(exported(resources));
    return underBudget(1000, () => fromInsomnia(text));
  };

  const deep = run(chain);
  assert.ok(validate(deep.doc).ok);
  assert.equal(deep.doc.blocks.reduce((most, b) => (b.type === 'heading' ? Math.max(most, b.level) : most), 0), 6);
  assert.equal(short(deep.doc.blocks.at(-1)), 'endpoint GET https://x.example.com');

  const looped = run(cycle);
  assert.ok(validate(looped.doc).ok);
  assert.deepEqual(looped.doc.blocks, []);
  assert.deepEqual(looped.notices.map((x) => [x.code, x.count]), [[PARENT_CYCLE, n]]);

  const cut = run(many);
  assert.ok(validate(cut.doc).ok);
  assert.equal(cut.notices.at(-1)?.code, 'import_work_spent');
  assert.equal(short(cut.doc.blocks.at(-1)), CUT);

  const body = run(big);
  assert.ok(validate(body.doc).ok);
  assert.equal(body.doc.blocks.at(-1).value.length, 5_000_002);
  // Past the budget, one more 5 MB body is cut with the budget notice.
  const over = run([...big, { ...big[1], _id: 'r2' }, { ...big[1], _id: 'r3' }]);
  assert.equal(over.notices.at(-1)?.code, 'import_work_spent');
  assert.equal(short(over.doc.blocks.at(-1)), CUT);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'pets.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Pets');
  assert.deepEqual(doc.blocks.map(short), ['# List pets', 'endpoint GET {{ _.base }}/pets', ['Parameter | Value', 'limit | 10']]);
  assert.deepEqual(format.ends, ['json']);
  assert.equal(format.root(format.sample, 'json'), true);
});
