// SPDX-License-Identifier: Apache-2.0
// fromBruno (bruno-import.js): a .bru file's sections with secrets hidden and no script, { } < > kept as text,
// and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { HIDDEN, LEFT_OUT, fromBruno } from './bruno-import.js';

const FILE = `meta {
  name: Create user
}

post {
  url: {{baseUrl}}/users?notify=true&api_key=URLSECRET
  body: json
  auth: bearer
}

params:query {
  notify: true
  ~dryRun: 1
  api_key: URLSECRET
}

headers {
  Content-Type: application/json
  Authorization: Bearer HEADERSECRET
}

auth:bearer {
  token: BEARERSECRET
}

body:json {
  {
    "name": "Ada",
    "tags": {"a": {}}
  }
}

vars:pre-request {
  team: core
  sessionToken: VARSECRET
}

assert {
  res.status: eq 201
  ~res.body.id: isString
}

script:pre-request {
  SCRIPTRAN = true;
}

tests {
  test("made", function() { TESTRAN });
}

docs {
  Adds a user. See [the guide](https://example.com/guide).
}
`;

// Each block in short: a heading as `# text`, a table as rows of cell words (code as `x`), an endpoint with its params.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `# ${words(b.content)}`
  : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | '))
  : b.type === 'api-endpoint' ? [`${b.method} ${b.path}`, ...(b.params ?? []).map((p) => `${p.name} ${p.in} ${p.description ?? ''}`)]
  : b.type === 'code' ? `\`\`\`${b.lang ?? ''}\n${b.value}`
  : b.type === 'list' ? b.items.map((i) => words(i.content))
  : words(b.content);

test('a .bru file imports to its docs, endpoint, headers, auth, body, vars and asserts; secrets hidden, no script', () => {
  const { doc, notices } = fromBruno(FILE, undefined, { title: 'create' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Create user');
  assert.deepEqual(doc.blocks.map(short), [
    'Adds a user. See the guide.',
    [`POST {{baseUrl}}/users?notify=true&api_key=${HIDDEN}`, 'notify query true', 'dryRun query (disabled) 1', `api_key query ${HIDDEN}`],
    '# Headers',
    ['Header | Value', 'Content-Type | `application/json`', `Authorization | ${HIDDEN}`],
    '# Auth',
    'Type: `bearer`',
    ['Key | Value', `token | ${HIDDEN}`],
    '# Body',
    '```json\n{\n  "name": "Ada",\n  "tags": {"a": {}}\n}',
    '# Variables (pre-request)',
    ['Name | Value', 'team | `core`', `sessionToken | ${HIDDEN}`],
    '# Assertions',
    ['`res.status: eq 201`', '`res.body.id: isString` (disabled)'],
  ]);
  assert.equal(doc.blocks[0].content.find((n) => n.type === 'link')?.href, 'https://example.com/guide');
  const json = JSON.stringify(doc);
  for (const secret of ['URLSECRET', 'HEADERSECRET', 'BEARERSECRET', 'VARSECRET', 'SCRIPTRAN', 'TESTRAN']) assert.equal(json.includes(secret), false, secret);
  assert.deepEqual(notices.map((n) => [n.code, n.line, n.fix]), [[LEFT_OUT, 43, 'scripts and tests are not part of an API usage doc and are never run: 2 left out']]);
  assert.equal(formatOf('create.bru', FILE)?.id, 'bruno');
  assert.equal(formatOf('create.bru', FILE).read(FILE, { name: 'create.bru' }).doc.title, 'Create user');
  assert.equal(fromBruno('get {\n  url: https://example.com\n}\n', undefined, { title: 'ping' }).doc.title, 'ping');
});

test('a user and password written in the request URL are hidden, as the HAR import does', () => {
  const { doc } = fromBruno('get {\n  url: https://alice:s3cr3t@api.example.com/users?page=1\n}\n');
  assert.ok(validate(doc).ok);
  assert.equal(JSON.stringify(doc).includes('s3cr3t'), false);
  assert.equal(doc.blocks.find((b) => b.type === 'api-endpoint').path, `https://${HIDDEN}@api.example.com/users?page=1`);
});

test('Bruno hides direct strings under secret JSON keys and preserves the rest of the body', () => {
  const body = '{"client_secret":"abc", "items":[{"to\\u006ben":"a\\\"b","Cookie":"abc"}], "user":"abc", "n":1.00}';
  const expected = '{"client_secret":"(hidden)", "items":[{"to\\u006ben":"(hidden)","Cookie":"(hidden)"}], "user":"abc", "n":1.00}';
  for (const kind of ['json', 'graphql:vars']) {
    const { doc, notices } = fromBruno('body:' + kind + ' {\n  ' + body + '\n}\n');
    assert.ok(doc.blocks.at(-1).value === expected, kind);
    assert.deepEqual(notices, []);
  }
});

test('Bruno limits JSON masking to unambiguous named strings in JSON bodies', () => {
  for (const [kind, body] of [
    ['text', '{"token":"abc"}'],
    ['json', '{"token":"abc"'],
    ['json', '{"token":"abc","to\\u006ben":"def"}'],
    ['json', '{"token":{"user":"abc"},"auth":true,"url":"https://h?token=abc"}'],
    ['json', '{"token":"abc","deep":' + '['.repeat(32) + '1' + ']'.repeat(32) + '}'],
    ['json', '{"token":"abc","large":"' + 'x'.repeat(2_000_000) + '"}'],
  ]) {
    const { doc } = fromBruno('body:' + kind + ' {\n  ' + body + '\n}\n');
    assert.ok(doc.blocks.at(-1).value === body, 'preserve the original body');
  }
});

test('a form body is a table and a text body keeps its kind', () => {
  // The method block names the form's kind formUrlEncoded; its block is body:form-urlencoded.
  const form = 'post {\n  url: https://example.com/login\n  body: formUrlEncoded\n}\n\nbody:json {\n  {}\n}\n\nbody:form-urlencoded {\n  user: ada\n  password: FORMSECRET\n  ~remember: yes\n}\n';
  const { doc } = fromBruno(form);
  assert.ok(validate(doc).ok);
  assert.equal(JSON.stringify(doc).includes('FORMSECRET'), false);
  assert.deepEqual(doc.blocks.map(short).slice(1), ['# Body', ['Field | Value', 'user | `ada`', `password | ${HIDDEN}`, 'remember (disabled) | `yes`']]);
  const xml = fromBruno('put {\n  url: https://example.com\n  body: xml\n}\n\nbody:json {\n  {}\n}\n\nbody:xml {\n  <a>{b}</a>\n}\n').doc;
  assert.deepEqual(xml.blocks.map(short).slice(1), ['# Body', '```xml\n<a>{b}</a>']);
});

test('{ } < > in names, values, bodies and asserts stay text', () => {
  const text = 'meta {\n  name: <script>alert(1)</script> {x}\n}\n\nget {\n  url: https://example.com/<a>/{{id}}\n}\n\nheaders {\n  X-Note: <i>{z}</i>\n}\n\nbody:text {\n  <p>{{ body }}</p>\n}\n\nassert {\n  res.body: contains "<b>{"\n}\n';
  const { doc } = fromBruno(text);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<script>alert(1)</script> {x}');
  assert.deepEqual(doc.blocks.map(short), [
    ['GET https://example.com/<a>/{{id}}'],
    '# Headers',
    ['Header | Value', 'X-Note | `<i>{z}</i>`'],
    '# Body',
    '```\n<p>{{ body }}</p>',
    '# Assertions',
    ['`res.body: contains "<b>{"`'],
  ]);
  for (const b of doc.blocks) for (const n of [...(b.content ?? []), ...(b.rows ?? []).flat(2), ...(b.items ?? []).flatMap((i) => i.content)]) assert.ok(n.type === 'text' || n.type === 'code', b.type);
  assert.equal(doc.blocks.some((b) => b.type === 'html' || b.type === 'link'), false);
});

test('a 5 MB body, 100,000 headers, an unclosed { block of 1 MB and 20,000 nested braces end with the budget notice, each under 1 s', () => {
  const CASES = {
    body: `post {\n  url: https://example.com\n  body: text\n}\n\nbody:text {\n  ${'x'.repeat(5_000_000)}\n}\n`,
    headers: `get {\n  url: https://example.com\n}\n\nheaders {\n${'  X-H: v\n'.repeat(100_000)}}\n`,
    unclosed: `post {\n  url: https://example.com\n  body: json\n}\n\nbody:json {\n${'  { "a": 1,\n'.repeat(80_000)}`,
    nested: `post {\n  url: https://example.com\n  body: json\n}\n\nbody:json {\n${'{'.repeat(20_000)}\n${'  {\n'.repeat(20_000)}}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromBruno(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // Under the default budget each still ends in time.
  for (const [name, text] of Object.entries(CASES)) assert.ok(validate(underBudget(1000, () => fromBruno(text)).doc).ok, name);
  assert.equal(fromBruno(CASES.headers).notices.at(-1)?.code, 'import_work_spent');
});
