// SPDX-License-Identifier: Apache-2.0
// fromBruno reads a Bruno .bru request file (bruno-import.js) to an API usage doc: secrets hidden, script and tests
// blocks never run, { } < > kept as text, unsafe links dropped, hostile inputs cut by the work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { HIDDEN, LEFT_OUT, fromBruno } from './bruno-import.js';

const FILE = `meta {
  name: Create user
  type: http
  seq: 1
}
post {
  url: {{baseUrl}}/users/:org
  body: json
  auth: bearer
}
params:query {
  notify: true
  ~limit: 10
  api_key: QUERYSECRET
}
params:path {
  org: acme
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
    "name": "Ada"
  }
}
body:text {
  stale body
}
vars:pre-request {
  userId: 7
  sessionToken: VARSECRET
}
assert {
  res.status: eq 201
  ~res.body.id: isDefined
}
script:pre-request {
  req.setHeader("X-Ran", "SCRIPTRAN");
}
tests {
  test("ok", () => TESTRAN);
}
docs {
  Creates one **user**.

  - Needs an admin token.
}
`;

// The doc's blocks in short: a heading as `# text`, a table as rows of cell words (code as `x`), an endpoint as
// `METHOD path` and its params, code as ```lang + its text, a list as `- item` lines, a paragraph as its words.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}`
  : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | '))
  : b.type === 'api-endpoint' ? [`${b.method} ${b.path}`, ...(b.params ?? []).map((p) => `${p.in} ${p.name}=${p.value ?? ''}${p.disabled ? ' disabled' : ''}`)]
  : b.type === 'code' ? `\`\`\`${b.lang ?? ''}\n${b.value}`
  : b.type === 'list' ? b.items.map((i) => `- ${words(i.content ?? i)}`)
  : words(b.content);

test('a .bru file imports to its title, intro, endpoint, headers, auth, body, vars and asserts; secrets hidden, scripts absent', () => {
  const { doc, notices } = fromBruno(FILE, undefined, { title: 'create-user' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Create user');
  assert.deepEqual(doc.blocks.map(short), [
    'Creates one user.',
    ['- Needs an admin token.'],
    ['POST {{baseUrl}}/users/:org', 'query notify=true', 'query limit=10 disabled', `query api_key=${HIDDEN}`, 'path org=acme'],
    '# Headers',
    ['Header | Value', 'Content-Type | `application/json`', `Authorization | ${HIDDEN}`],
    '# Auth',
    'Type: `bearer`',
    ['Field | Value', `token | ${HIDDEN}`],
    '# Body (json)',
    '```json\n{\n  "name": "Ada"\n}',
    '# Variables (pre-request)',
    ['Name | Value', 'userId | `7`', `sessionToken | ${HIDDEN}`],
    '# Assertions',
    ['- `res.status: eq 201`', '- `res.body.id: isDefined` (disabled)'],
  ]);
  const json = JSON.stringify(doc);
  for (const secret of ['QUERYSECRET', 'HEADERSECRET', 'BEARERSECRET', 'VARSECRET', 'SCRIPTRAN', 'TESTRAN', 'stale body']) assert.equal(json.includes(secret), false, secret);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[LEFT_OUT, 42]]);
  assert.equal(formatOf('create-user.bru', FILE)?.id, 'bruno');
  assert.equal(formatOf('create-user.bru', FILE).read(FILE, { name: 'create-user.bru' }).doc.title, 'Create user');
  assert.equal(fromBruno('get {\n  url: https://example.com\n}\n', undefined, { title: 'ping' }).doc.title, 'ping');
});

test('{ } < > in the name, docs, headers, body, vars and asserts stay text; unsafe links are dropped', () => {
  const text = 'meta {\n  name: <script>alert(1)</script> {x}\n}\n\nget {\n  url: https://example.com/<a>\n}\n\nheaders {\n  X-Note: <i>{z}</i>\n}\n\nbody:xml {\n  <p>{{ body }}</p>\n}\n\nvars:post-response {\n  tag: <b>{y}</b>\n}\n\nassert {\n  res.body: eq <b>\n}\n\ndocs {\n  A <b>{{ y }}</b> <script>alert(2)</script> note, `<i>` kept.\n\n  [bad](javascript:alert(3)) ![img](javascript:alert(4))\n}\n';
  const { doc } = fromBruno(text);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<script>alert(1)</script> {x}');
  assert.deepEqual(doc.blocks.map(short), [
    'A <b>{{ y }}</b> <script>alert(2)</script> note, `<i>` kept.',
    'bad img',
    ['GET https://example.com/<a>'],
    '# Headers',
    ['Header | Value', 'X-Note | `<i>{z}</i>`'],
    '# Body (xml)',
    '```xml\n<p>{{ body }}</p>',
    '# Variables (post-response)',
    ['Name | Value', 'tag | `<b>{y}</b>`'],
    '# Assertions',
    ['- `res.body: eq <b>`'],
  ]);
  assert.equal(JSON.stringify(doc).includes('javascript:'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'html' || b.type === 'image'), false);
});

test('a 5 MB body, 100,000 headers, an unclosed block of 1 MB and 20,000 nested braces end with the budget notice, each under 1 s', () => {
  const CASES = {
    body: `post {\n  url: https://example.com\n}\n\nbody:text {\n  ${'x'.repeat(5_000_000)}\n}\n`,
    headers: `get {\n  url: https://example.com\n}\n\nheaders {\n${'  X-H: v\n'.repeat(100_000)}}\n`,
    unclosed: `get {\n  url: https://example.com\n}\n\nbody:json {\n${'  "a": 1,\n'.repeat(100_000)}`,
    nested: `post {\n  url: https://example.com\n}\n\nbody:json {\n${'  {\n'.repeat(20_000)}${'  }\n'.repeat(20_000)}}\n`,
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
