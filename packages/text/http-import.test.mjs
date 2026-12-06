// SPDX-License-Identifier: Apache-2.0
// fromHttp reads a .http or .rest request file (http-import.js): a variables table with secret values hidden,
// each ### request as a section with its description, endpoint, headers (Authorization hidden) and body; < file
// bodies named, never read; response handlers left out, never run; { } < > in the file's text kept as text; and
// hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { HIDDEN, LEFT_OUT, fromHttp } from './http-import.js';

const FILE = `@host = https://api.example.com
@API_TOKEN = abc123-SECRETVALUE
@page = 2

### List users
# Every user, newest first.
// Pages of 20.
GET {{host}}/users?page={{page}} HTTP/1.1
Accept: application/json
Authorization: Bearer AUTHSECRET

> {%
  client.global.set("first", response.body[0].id);
  HANDLERRAN
%}

### Add a user
POST {{host}}/users
  ?notify=true
Content-Type: application/json; charset=utf-8

{
  "name": "Ada"
}

### Upload
# @name upload
PUT {{host}}/files/a.png
Content-Type: image/png

< ./does-not-exist/a.png
`;

// The doc's blocks in short: a heading as `# text`, a table as rows of cell words (code as `x`), an endpoint as
// `METHOD path`, code as ```lang + its text, a paragraph as its words.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}`
  : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | '))
  : b.type === 'api-endpoint' ? `${b.method} ${b.path}`
  : b.type === 'code' ? `\`\`\`${b.lang ?? ''}\n${b.value}`
  : words(b.content);

test('a request file imports to its variables, sections, endpoints, headers and bodies; secrets hidden, handlers absent, no file read', () => {
  const { doc, notices } = fromHttp(FILE, undefined, { title: 'api' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'api');
  assert.deepEqual(doc.blocks.map(short), [
    '# Variables',
    ['Name | Value', '`host` | `https://api.example.com`', `\`API_TOKEN\` | ${HIDDEN}`, '`page` | `2`'],
    '# List users',
    'Every user, newest first. Pages of 20.',
    'GET {{host}}/users?page={{page}}',
    ['Header | Value', 'Accept | `application/json`', `Authorization | ${HIDDEN}`],
    '# Add a user',
    'POST {{host}}/users?notify=true',
    ['Header | Value', 'Content-Type | `application/json; charset=utf-8`'],
    '```json\n{\n  "name": "Ada"\n}',
    '# Upload',
    'PUT {{host}}/files/a.png',
    ['Header | Value', 'Content-Type | `image/png`'],
    'Body from the file `./does-not-exist/a.png` (not read).',
  ]);
  const json = JSON.stringify(doc);
  for (const secret of ['SECRETVALUE', 'AUTHSECRET', 'HANDLERRAN', 'client.global']) assert.equal(json.includes(secret), false, secret);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[LEFT_OUT, 12]]);
  for (const name of ['api.http', 'api.rest']) {
    assert.equal(formatOf(name, FILE)?.id, 'http');
    assert.equal(formatOf(name, FILE).read(FILE, { name }).doc.title, 'api');
  }
});

test('a secret query parameter, JSON body key or form field has its value hidden in the heading, endpoint and body', () => {
  const text = 'GET https://api.example.com/x?api_key=abc&page=2\n\n###\nPOST https://api.example.com/login\nContent-Type: application/json\n\n{"user": "ada", "password": "p1", "pin_token": 42, "note": "keep \\" me"}\n\n###\nPOST https://api.example.com/form\nContent-Type: application/x-www-form-urlencoded\n\nuser=ada&client_secret=s3\n';
  const { doc } = fromHttp(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    `# GET https://api.example.com/x?api_key=${HIDDEN}&page=2`,
    `GET https://api.example.com/x?api_key=${HIDDEN}&page=2`,
    '# POST https://api.example.com/login',
    'POST https://api.example.com/login',
    ['Header | Value', 'Content-Type | `application/json`'],
    `\`\`\`json\n{"user": "ada", "password": "${HIDDEN}", "pin_token": "${HIDDEN}", "note": "keep \\" me"}`,
    '# POST https://api.example.com/form',
    'POST https://api.example.com/form',
    ['Header | Value', 'Content-Type | `application/x-www-form-urlencoded`'],
    `\`\`\`\nuser=ada&client_secret=${HIDDEN}`,
  ]);
  const json = JSON.stringify(doc);
  for (const secret of ['abc', 'p1', '42', 's3']) assert.equal(json.includes(secret), false, secret);
});

test('{ } < > in titles, comments, headers and bodies stay text', () => {
  const text = '### <script>alert(1)</script> {x}\n# a <b>{{ y }}</b> note\nGET https://example.com/<a>\nX-Note: <i>{z}</i>\nContent-Type: text/html\n\n<p>{{ body }}</p>\n';
  const { doc } = fromHttp(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '# <script>alert(1)</script> {x}',
    'a <b>{{ y }}</b> note',
    'GET https://example.com/<a>',
    ['Header | Value', 'X-Note | `<i>{z}</i>`', 'Content-Type | `text/html`'],
    '```html\n<p>{{ body }}</p>',
  ]);
  for (const b of doc.blocks) for (const n of [...(b.content ?? []), ...(b.rows ?? []).flat(2)]) assert.ok(n.type === 'text' || n.type === 'code', b.type);
  assert.equal(doc.blocks.some((b) => b.type === 'html' || b.type === 'link'), false);
});

test('100,000 requests, a 5 MB body, 50,000 header lines and an unclosed {% script of 1 MB end with the budget notice, each under 1 s', () => {
  const CASES = {
    requests: Array.from({ length: 100_000 }, (_, i) => `### r${i}\nGET https://example.com/${i}\n`).join(''),
    body: `POST https://example.com\nContent-Type: text/plain\n\n${'x'.repeat(5_000_000)}\n`,
    headers: `GET https://example.com\n${'X-H: v\n'.repeat(50_000)}`,
    script: `GET https://example.com\n\n> {%\n${'x = 1;\n'.repeat(150_000)}`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromHttp(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // What was read before the cut is kept.
  assert.ok(fromHttp(CASES.requests, { budget: 100_000 }).doc.blocks.filter((b) => b.type === 'api-endpoint').length > 100);
  // Under the default budget each still ends in time.
  for (const [name, text] of Object.entries(CASES)) assert.ok(validate(underBudget(1000, () => fromHttp(text)).doc).ok, name);
  assert.equal(fromHttp(CASES.requests).notices.at(-1)?.code, 'import_work_spent');
});
