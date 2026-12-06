// SPDX-License-Identifier: Apache-2.0
// fromHar reads a HAR file (har-import.js): the page title as the title, a summary by status with the five
// slowest, then each request in time order with its endpoint, status, headers and text bodies; every cookie,
// auth header and secret-named parameter, form field or JSON key shown as (hidden); binary bodies named only;
// { } < > kept as text; and hostile files cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { BODY_CUT, fromHar } from './har-import.js';
import { format } from './formats/har.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) =>
  b.type === 'heading' ? `# ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'api-endpoint' ? `${b.method} ${b.path}` : b.type === 'code' ? `code ${b.lang ?? ''}: ${b.value}` : words(b.content);
const CUT = "The rest of this trace was not read: the import's work budget ran out.";
const at = (s) => `2026-03-04T10:00:${s}.000Z`;
const h = (pairs) => Object.entries(pairs).map(([name, value]) => ({ name, value }));
const res = (status, statusText, mimeType, extra = {}) => ({ status, statusText, headers: [], content: { mimeType, size: 10, ...extra } });

const HAR = {
  log: {
    version: '1.2',
    creator: { name: 'WebInspector', version: '537.36' },
    pages: [{ id: 'p1', title: 'Shop checkout' }],
    entries: [
      { startedDateTime: at('05'), time: 300, request: { method: 'GET', url: 'https://cdn.example.com/font.woff2', headers: [] }, response: res(200, 'OK', 'font/woff2', { size: 2048, text: 'd09GMgAB', encoding: 'base64' }) },
      { startedDateTime: at('01'), time: 40, serverIPAddress: '10.0.0.9', request: { method: 'get', url: 'https://api.example.com/items?page=2&api_key=abc123', headers: h({ Accept: 'application/json' }) }, response: { ...res(200, 'OK', 'application/json', { text: '{"items": [1], "access_token": "tok-1", "count": 1}' }), headers: h({ 'X-Request-Id': 'r1' }) } },
      { startedDateTime: at('02'), time: 90, request: { method: 'POST', url: 'https://api.example.com/login', headers: [], postData: { mimeType: 'application/x-www-form-urlencoded', text: 'user=ann&password=hunter2' } }, response: res(302, 'Found', '') },
      { startedDateTime: at('03'), time: 500, request: { method: 'GET', url: 'https://api.example.com/boom', headers: [] }, response: res(500, 'Internal Server Error', 'text/plain', { text: 'oops' }) },
      { startedDateTime: at('04'), time: 20, request: { method: 'GET', url: 'https://cdn.example.com/logo.png', headers: [] }, response: res(200, 'OK', 'image/png', { size: 5000, text: 'iVBORw0K', encoding: 'base64' }) },
      {
        startedDateTime: at('06'),
        time: 10,
        request: { method: 'GET', url: 'https://api.example.com/me', headers: h({ Cookie: 'sid=s1', Authorization: 'Bearer t1', 'Proxy-Authorization': 'Basic p1', 'X-Session-Id': 's2', Referer: 'https://shop.example.com/?token=t2' }), cookies: [{ name: 'sid', value: 's1' }] },
        response: { status: 200, statusText: 'OK', headers: h({ 'Set-Cookie': 'sid=s3' }), cookies: [{ name: 'sid', value: 's3' }], content: { size: 0, mimeType: '' } },
      },
    ],
  },
};

test('a HAR with a page and six requests imports to its summary and sections, every secret hidden and binary bodies named only', () => {
  const { doc, notices } = fromHar(JSON.stringify(HAR), undefined, { title: 'trace' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Shop checkout');
  const text = JSON.stringify(doc);
  for (const secret of ['abc123', 'hunter2', 'tok-1', 'sid=', 's1', 's2', 's3', 't1', 't2', 'p1', '10.0.0.9', 'd09G', 'iVBOR']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(doc.blocks.map(short), [
    'Recorded with WebInspector 537.36.', 'Page: Shop checkout.',
    '# Summary', '6 requests, 6.9 KB received.', ['Status | Requests', '200 | 4', '302 | 1', '500 | 1'], 'Slowest requests:', ['Request | Status | Time', '[GET /boom](#request-3) | 500 | 500 ms', '[GET /font.woff2](#request-5) | 200 | 300 ms', '[POST /login](#request-2) | 302 | 90 ms', '[GET /items](#request-1) | 200 | 40 ms', '[GET /logo.png](#request-4) | 200 | 20 ms'],
    '# GET /items', 'GET https://api.example.com/items?page=2&api_key=(hidden)', `Status 200 OK, 40 ms, 10 B received, started ${at('01')}.`, 'Request headers:', ['Name | Value', 'Accept | application/json'], 'Response headers:', ['Name | Value', 'X-Request-Id | r1'], 'Response body (application/json):', 'code json: {"items": [1], "access_token": "(hidden)", "count": 1}',
    '# POST /login', 'POST https://api.example.com/login', `Status 302 Found, 90 ms, 10 B received, started ${at('02')}.`, 'Request body (application/x-www-form-urlencoded):', ['Name | Value', 'user | ann', 'password | (hidden)'], 'Response body: unknown type, 10 B, not in the file.',
    '# GET /boom', 'GET https://api.example.com/boom', `Status 500 Internal Server Error, 500 ms, 10 B received, started ${at('03')}.`, 'Response body (text/plain):', 'code : oops',
    '# GET /logo.png', 'GET https://cdn.example.com/logo.png', `Status 200 OK, 20 ms, 4.9 KB received, started ${at('04')}.`, 'Response body: image/png, 4.9 KB, not shown.',
    '# GET /font.woff2', 'GET https://cdn.example.com/font.woff2', `Status 200 OK, 300 ms, 2.0 KB received, started ${at('05')}.`, 'Response body: font/woff2, 2.0 KB, not shown.',
    '# GET /me', 'GET https://api.example.com/me', `Status 200 OK, 10 ms, 0 B received, started ${at('06')}.`, 'Request headers:', ['Name | Value', 'Cookie | (hidden)', 'Authorization | (hidden)', 'Proxy-Authorization | (hidden)', 'X-Session-Id | (hidden)', 'Referer | https://shop.example.com/?token=(hidden)'], 'Response headers:', ['Name | Value', 'Set-Cookie | (hidden)'],
  ]);
});

test('a text body is cut at 4 KB, and { } < > in the text stay text', () => {
  const entry = (url, text) => ({ startedDateTime: at('01'), time: 1, request: { method: 'GET', url, headers: h({ 'X-Note': '<script>{x}</script>' }) }, response: res(200, 'OK', 'text/html', { size: text.length, text }) });
  const { doc, notices } = fromHar(JSON.stringify({ log: { entries: [entry('https://a.example/<b>{y}</b>', `<p>{{ name }}</p>${'x'.repeat(9000)}`)] } }));
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  const shown = doc.blocks.map(short);
  assert.ok(shown.includes('# GET /<b>{y}</b>'));
  assert.deepEqual(shown.filter(Array.isArray).at(-1), ['Name | Value', 'X-Note | <script>{x}</script>']);
  assert.ok(shown.includes('Response body (text/html, the first 4 KB of 8.8 KB):'));
  const code = doc.blocks.find((b) => b.type === 'code');
  assert.equal(code.value.length, BODY_CUT);
  assert.ok(code.value.startsWith('<p>{{ name }}</p>'));
  // A secret value cut at 4 KB is hidden all the same.
  const json = `{"pad": "${'p'.repeat(4000)}", "token": "${'s'.repeat(500)}"}`;
  const cut = fromHar(JSON.stringify({ log: { entries: [{ ...entry('https://a.example/j', ''), response: res(200, 'OK', 'application/json', { text: json }) }] } })).doc;
  assert.match(cut.blocks.find((b) => b.type === 'code').value, /"token": "\(hidden\)"$/);
});

test('a JSON body sent as text/plain has its secrets hidden, an object or array value whole', () => {
  const text = '{"user": "ann", "password":"p1","api_key":{"v": "k1", "n": [1]}, "tokens": ["t1", {"x": "}"}], "count": 2}';
  const entry = { startedDateTime: at('01'), time: 1, request: { method: 'POST', url: 'https://a.example/login', headers: [], postData: { mimeType: 'text/plain;charset=UTF-8', text } }, response: res(200, 'OK', '') };
  const { doc } = fromHar(JSON.stringify({ log: { entries: [entry] } }));
  assert.ok(validate(doc).ok);
  const json = JSON.stringify(doc);
  for (const secret of ['p1', 'k1', 't1']) assert.ok(!json.includes(secret), secret);
  assert.equal(doc.blocks.find((b) => b.type === 'code').value, '{"user": "ann", "password":"(hidden)","api_key":"(hidden)", "tokens": "(hidden)", "count": 2}');
});

test('the .har ending is HAR, and text that is no HAR is refused', () => {
  assert.equal(formatOf('shop.har', format.sample)?.id, 'har');
  assert.match(fromHar('not json').failure.message, /not JSON/);
  assert.match(fromHar('{"log": {}}').failure.message, /not a HAR file/);
  const { doc, notices } = format.read(format.sample, { name: 'shop.har' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.ok(!JSON.stringify(doc).includes('abc'));
});

test('100,000 requests, a 10 MB response text and 50,000 headers on one request end with the budget notice, each under 1 s', () => {
  const one = (extra = {}) => ({ startedDateTime: at('01'), time: 1, request: { method: 'GET', url: 'https://a.example/x', headers: [] }, response: res(200, 'OK', 'text/plain'), ...extra });
  const CASES = {
    entries: JSON.stringify({ log: { entries: Array.from({ length: 100_000 }, () => one()) } }),
    body: JSON.stringify({ log: { entries: [one({ response: res(200, 'OK', 'application/json', { text: `{"a": "${'y'.repeat(10_000_000)}"}` }) })] } }),
    headers: JSON.stringify({ log: { entries: [one({ request: { method: 'GET', url: 'https://a.example/x', headers: Array.from({ length: 50_000 }, (_, i) => ({ name: `X-${i}`, value: 'v'.repeat(200) })) } })] } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromHar(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
  // Under a budget that lets every pass run (each body read, every header row made), each still ends in time.
  for (const [name, text] of Object.entries(CASES)) assert.ok(validate(underBudget(1000, () => fromHar(text, { budget: 40_000_000 })).doc).ok, name);
});
