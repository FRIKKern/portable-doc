// SPDX-License-Identifier: Apache-2.0
// fromAsyncApi reads an AsyncAPI 2.x or 3.x description (asyncapi-import.js): info first, servers as a table, a
// heading per channel with its parameters, a heading per operation with each message's payload as a fields table
// and its examples as json code; an external $ref stays as text with a notice, never read or fetched; a .json
// taken only with an asyncapi key of 2.x or 3.x; and hostile descriptions cut by the import's one work meter in
// under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { asyncApiRoot, fromAsyncApi, REF_EXTERNAL } from './asyncapi-import.js';
import { format } from './formats/asyncapi.js';

// The doc's blocks in short: a heading as `# text {id}`, a table as its rows of cell words joined by ' | ',
// a code block as `code:lang value`, anything else as its words.
const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}${b.id ? ` {${b.id}}` : ''}` : b.type === 'code' ? `code:${b.lang} ${b.value}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const read = (api) => fromAsyncApi(JSON.stringify(api), undefined, { title: 'api' });
const FIELDS = 'Path | Type | Required | Description';
const SERVERS = 'Name | Address | Protocol | Description';
const PARAMS = 'Parameter | Type | Allowed | Description';

const V2 = {
  asyncapi: '2.6.0',
  info: { title: 'Streetlights', version: '1.0.0', description: 'Turn **lights** on.' },
  servers: { prod: { url: 'mqtt://test.example.com:1883', protocol: 'mqtt', protocolVersion: '5', description: 'Main broker' } },
  defaultContentType: 'application/json',
  channels: {
    'light/{streetlightId}/measured': {
      description: 'Light   readings.',
      parameters: { streetlightId: { $ref: '#/components/parameters/streetlightId' } },
      subscribe: { operationId: 'receiveLight', summary: 'Inform about light', message: { $ref: '#/components/messages/lightMeasured' } },
    },
    'light/{streetlightId}/turn/on': {
      publish: { operationId: 'turnOn', message: { oneOf: [{ $ref: '#/components/messages/turnOn' }, { name: 'dim', contentType: 'text/plain', payload: { type: 'string' } }] } },
    },
  },
  components: {
    parameters: { streetlightId: { description: 'The light id.', schema: { type: 'string', enum: ['a1', 'b2'] } } },
    messages: {
      lightMeasured: {
        name: 'lightMeasured', description: 'Light **level**.', payload: { $ref: '#/components/schemas/Reading' },
        examples: [{ name: 'dark', payload: { lumens: 0, sentAt: '2026-01-01T00:00:00Z' } }, { headers: { a: 1 } }],
      },
      turnOn: { name: 'turnOn', payload: { type: 'object', properties: { command: { type: 'string', enum: ['on'] } } } },
    },
    schemas: {
      Reading: { type: 'object', required: ['lumens'], properties: { lumens: { type: 'integer', minimum: 0, description: 'Light intensity' }, sentAt: { $ref: '#/components/schemas/sentAt' }, where: { type: 'object', properties: { lat: { type: 'number' } } } } },
      sentAt: { type: 'string', format: 'date-time', description: 'When sent' },
    },
  },
};

test('a 2.6 description imports to its servers, channels with parameters, operations, payload fields and examples', () => {
  const { doc, notices } = read(V2);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Streetlights');
  assert.deepEqual(doc.blocks.map(short), [
    'Version 1.0.0',
    'Turn lights on.',
    [SERVERS, 'prod | mqtt://test.example.com:1883 | mqtt 5 | Main broker'],
    '# light/{streetlightId}/measured',
    'Light   readings.',
    [PARAMS, 'streetlightId | string | a1, b2 | The light id.'],
    '## Subscribe: Inform about light {receiveLight}',
    'Message: lightMeasured (application/json)',
    'Light level.',
    [FIELDS, 'lumens | integer | yes | Light intensity', 'sentAt | sentAt | no | When sent', 'where | object | no | ', 'where.lat | number | no | '],
    'Example dark:',
    'code:json {\n  "lumens": 0,\n  "sentAt": "2026-01-01T00:00:00Z"\n}',
    '# light/{streetlightId}/turn/on',
    '## Publish: turnOn {turnOn}',
    'Message: turnOn (application/json)',
    [FIELDS, 'command | string | no | '],
    'Message: dim (text/plain)',
    'Payload: string',
  ]);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('lights.json', JSON.stringify(V2)), { doc, notices });
});

const V3 = {
  asyncapi: '3.0.0',
  info: { title: 'Accounts', version: '2.0' },
  servers: { dev: { host: 'localhost:5672', pathname: '/v1', protocol: 'amqp' } },
  channels: {
    userSignedUp: {
      address: 'user/{userId}/signedup', description: 'New users.',
      parameters: { userId: { description: 'Who', enum: ['x', 'y'] } },
      messages: { signedUp: { $ref: '#/components/messages/SignedUp' } },
    },
  },
  operations: {
    sendSignedUp: { action: 'send', channel: { $ref: '#/channels/userSignedUp' }, title: 'Announce a user', messages: [{ $ref: '#/channels/userSignedUp/messages/signedUp' }] },
    onSignedUp: { action: 'receive', channel: { $ref: '#/channels/userSignedUp' } },
    lost: { action: 'send', channel: { $ref: '#/channels/gone' } },
  },
  components: {
    messages: {
      SignedUp: { name: 'SignedUp', contentType: 'application/json', payload: { schemaFormat: 'application/vnd.aai.asyncapi+json;version=3.0.0', schema: { type: 'object', properties: { user: { type: 'object', properties: { name: { type: 'string' } } }, tags: { type: 'array', items: { type: 'string' } } } } }, examples: [{ payload: { user: { name: 'Ada' } } }] },
    },
  },
};

test('a 3.0 description imports its operations under their channels, the channel messages when an operation names none', () => {
  const { doc, notices } = read(V3);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  const signedUp = ['Message: SignedUp (application/json)', [FIELDS, 'user | object | no | ', 'user.name | string | no | ', 'tags | array of string | no | '], 'Example 1:', 'code:json {\n  "user": {\n    "name": "Ada"\n  }\n}'];
  assert.deepEqual(doc.blocks.map(short), [
    'Version 2.0',
    [SERVERS, 'dev | localhost:5672/v1 | amqp | '],
    '# user/{userId}/signedup',
    'New users.',
    [PARAMS, 'userId | string | x, y | Who'],
    '## Send: Announce a user {sendSignedUp}',
    ...signedUp,
    '## Receive: onSignedUp {onSignedUp}',
    ...signedUp,
    '# Other operations',
    '## Send: lost {lost}',
  ]);
});

test('a .json is taken only when its root object has an asyncapi key of 2.x or 3.x', () => {
  const openapi = '{"openapi":"3.0.0","info":{"title":"API","version":"1"},"paths":{}}';
  for (const text of ['{"title":"Doc","blocks":[]}', openapi, '{"asyncapi":"1.2.0","info":{}}', '{"info":{"asyncapi":"2.6.0"}}', '[{"asyncapi":"3.0.0"}]']) {
    assert.equal(asyncApiRoot(text), false, text);
    assert.notEqual(formatOf('doc.json', text)?.id, 'asyncapi', text);
  }
  assert.equal(formatOf('doc.json', openapi)?.id, 'openapi');
  assert.equal(formatOf('a.json', '{"info":{},"asyncapi":"3.0.0"}')?.id, 'asyncapi');
  assert.equal(formatOf('a.asyncapi', '')?.id, 'asyncapi');
  assert.match(fromAsyncApi('not json').failure.message, /not JSON/);
  assert.match(fromAsyncApi('{"asyncapi":"1.0"}').failure.message, /not an AsyncAPI description/);
});

test('an external $ref stays as text with a notice, and nothing is read or fetched', () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    throw new Error('no fetch');
  };
  try {
    const channel = { subscribe: { message: { payload: { type: 'object', properties: { a: { $ref: 'https://example.com/a.json' } } } } }, publish: { message: { payload: { $ref: './b.json#/B' } } } };
    const { doc, notices } = read({ asyncapi: '2.6.0', channels: { c: channel } });
    assert.deepEqual(doc.blocks.map(short), ['# c', '## Publish', 'Message', 'Payload: ./b.json#/B', '## Subscribe', 'Message', [FIELDS, 'a | https://example.com/a.json | no | ']]);
    assert.ok(!JSON.stringify(doc).includes('"link"'));
    assert.deepEqual(notices.map((n) => [n.code, n.ref]).sort(), [[REF_EXTERNAL, './b.json#/B'], [REF_EXTERNAL, 'https://example.com/a.json']]);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);
});

test('{ } < > in the text stay text, as written', () => {
  const payload = { type: 'object', properties: { '<b>{y}': { type: 'string', description: 'Use {{ name }} or <i>' } } };
  const { doc, notices } = read({ asyncapi: '3.0.0', info: { title: 'A <script>{x}</script>' }, channels: { '<c>': { address: '{room}/<x>', messages: { m: { name: '<m>{}', payload } } } }, operations: { o: { action: 'send', channel: { $ref: '#/channels/<c>' }, title: '{{t}} <u>' } } });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'A <script>{x}</script>');
  assert.deepEqual(doc.blocks.map(short), ['# {room}/<x>', '## Send: {{t}} <u> {o}', 'Message: <m>{}', [FIELDS, '<b>{y} | string | no | Use {{ name }} or <i>']]);
});

test('a 10,000-deep payload, a $ref cycle of 50,000 hops and 20,000 channels end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  // 20,000 channels, each one operation whose message's payload is the schema named.
  const api = (payload, schemas = {}) => ({ asyncapi: '2.6.0', channels: Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`c${i}`, { subscribe: { message: { payload } } }])), components: { schemas } });
  const deep = JSON.stringify(api({ $ref: '#/components/schemas/Deep' }, { Deep: 'DEEP' })).replace('"DEEP"', `${'{"type":"object","properties":{"a":'.repeat(n)}{"type":"string"}${'}}'.repeat(n)}`);
  const cycle = api({ $ref: '#/components/schemas/S0' }, Object.fromEntries(Array.from({ length: 50_000 }, (_, i) => [`S${i}`, { $ref: `#/components/schemas/S${(i + 1) % 50_000}` }])));
  const CASES = { deep, cycle: JSON.stringify(cycle), channels: JSON.stringify(api({ type: 'object', properties: { a: { type: 'string' } } })) };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromAsyncApi(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this description was not read: the import's work budget ran out.", name);
  }
  // The deep payload's table stops at six levels; the cycle at the eighth $ref.
  const { doc } = fromAsyncApi(deep);
  assert.deepEqual(doc.blocks[3].rows.map((r) => words(r[0])), ['a', 'a.a', 'a.a.a', 'a.a.a.a', 'a.a.a.a.a', 'a.a.a.a.a.a']);
  assert.deepEqual(fromAsyncApi(CASES.cycle).doc.blocks.slice(0, 4).map(short), ['# c0', '## Subscribe', 'Message', 'Payload: S8 (too deep)']);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'lights.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Lights');
  assert.deepEqual(doc.blocks.map(short), ['Version 1.0', '# light/{id}', [PARAMS, 'id | string |  | The light'], '## Receive: onLit {onLit}', 'Message: lit', [FIELDS, 'lux | integer | no | ']]);
  assert.deepEqual(format.ends, ['asyncapi', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
});
