import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { LINT_OPTIONS, LINT_RULES } from '../cli/check-sarif.js';
import { RULES } from '../cli/lint-core.js';
import { createServer } from './index.js';

// Each lint rule is a resource, portable-doc://rules/<id>, made from the rule metadata, and each
// problem the lint tool gives links to its rule's resource.

const RESOURCE_NOT_FOUND = -32002;

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  return client;
}

async function withClient(fn) {
  const client = await connect();
  try {
    await fn(client);
  } finally {
    await client.close();
  }
}

const read = async (client, uri) => {
  const { contents } = await client.readResource({ uri });
  assert.equal(contents.length, 1);
  assert.equal(contents[0].uri, uri);
  assert.equal(contents[0].mimeType, 'text/markdown');
  return contents[0].text;
};

test('resources/list gives portable-doc://rules and resources/templates/list portable-doc://rules/{id}', () => withClient(async (client) => {
  const { resources } = await client.listResources();
  const listed = resources.find((r) => r.uri === 'portable-doc://rules');
  assert.ok(listed, 'portable-doc://rules is listed');
  assert.equal(listed.mimeType, 'text/markdown');
  const { resourceTemplates } = await client.listResourceTemplates();
  assert.deepEqual(resourceTemplates.map((t) => t.uriTemplate), ['portable-doc://rules/{id}']);
}));

test('portable-doc://rules gives one line per rule with its uri and meaning', () => withClient(async (client) => {
  const lines = (await read(client, 'portable-doc://rules')).split('\n').filter((l) => l.startsWith('- '));
  assert.equal(lines.length, RULES.length);
  RULES.forEach((id, n) => {
    assert.ok(lines[n].startsWith(`- [${id}](portable-doc://rules/${id}): `), lines[n]);
    assert.ok(lines[n].includes(LINT_RULES[id][0]), lines[n]);
  });
}));

test('portable-doc://rules/long-sentence gives its meaning, example, fix and maxSentenceWords from the metadata', () => withClient(async (client) => {
  const text = await read(client, 'portable-doc://rules/long-sentence');
  const [short, help] = LINT_RULES['long-sentence'];
  assert.ok(text.startsWith(`# long-sentence\n\n${short}.\n`), text);
  assert.ok(text.includes(`## Fix\n\n${help}\n`), text);
  assert.ok(text.includes('lint --fix leaves it to you'), text);
  assert.ok(text.includes('portable-doc lint doc.json --max-sentence-words 10 gives:'), text);
  assert.match(text, /- long-sentence at \/blocks\/0: the sentence /);
  assert.ok(text.includes('Boats leave the harbour on the morning tide. They come back in before dark.'), 'the fixed doc');
  const [option] = LINT_OPTIONS['long-sentence'];
  assert.ok(text.includes(`### maxSentenceWords\n\n${option.meaning}\n`), text);
  assert.ok(text.includes(`- Type: ${option.type}\n- Default: ${option.default}\n`), text);
  assert.ok(text.includes(JSON.stringify({ lint: { maxSentenceWords: option.example } }, null, 2)), text);
}));

test('every rule in lint-core has a resource, with its meaning, fix and example', () => withClient(async (client) => {
  assert.ok(RULES.length > 0);
  for (const id of RULES) {
    const text = await read(client, `portable-doc://rules/${id}`);
    assert.ok(text.startsWith(`# ${id}\n\n${LINT_RULES[id][0]}.\n`), id);
    assert.ok(text.includes(`## Fix\n\n${LINT_RULES[id][1]}\n`), id);
    assert.match(text, new RegExp(`\\n- ${id} at `), `${id}'s example fails it`);
    for (const { key } of Object.hasOwn(LINT_OPTIONS, id) ? LINT_OPTIONS[id] : []) assert.ok(text.includes(`### ${key}\n`), `${id} names ${key}`);
  }
}));

test('an unknown rule id is resource-not-found naming the closest rule', () => withClient(async (client) => {
  const refused = (uri, check) => assert.rejects(client.readResource({ uri }), (e) => e.code === RESOURCE_NOT_FOUND && e.message.includes(uri) && check(e.message));
  await refused('portable-doc://rules/long-sentense', (m) => m.includes('did you mean portable-doc://rules/long-sentence?'));
  await refused('portable-doc://rules/toString', (m) => !m.includes('did you mean') && m.includes('portable-doc://rules lists the rules'));
}));

test('each problem the lint tool gives carries its rule\'s uri', () => withClient(async (client) => {
  const doc = { blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] }, { type: 'heading', level: 4, content: [{ type: 'text', value: 'Spring tides' }] }, { type: 'image', src: 'harbour.jpg' }] };
  const one = JSON.parse((await client.callTool({ name: 'lint', arguments: { doc } })).content[0].text);
  assert.deepEqual(one.problems.map((p) => [p.rule, p.uri]), [['heading-jump', 'portable-doc://rules/heading-jump'], ['image-alt', 'portable-doc://rules/image-alt']]);
  const many = JSON.parse((await client.callTool({ name: 'lint', arguments: { docs: [{ name: 'a.json', doc }] } })).content[0].text);
  for (const p of many.docs[0].problems) assert.equal(p.uri, `portable-doc://rules/${p.rule}`);
  await read(client, one.problems[0].uri);
}));
