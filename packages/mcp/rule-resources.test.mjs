import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { LINT_EXAMPLES, LINT_OPTIONS, LINT_RULES } from '../cli/check-sarif.js';
import { RULES } from '../cli/lint-core.js';
import { createServer } from './index.js';

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  return client;
}

const read = async (client, uri) => {
  const { contents } = await client.readResource({ uri });
  assert.equal(contents.length, 1);
  assert.equal(contents[0].uri, uri);
  assert.equal(contents[0].mimeType, 'text/markdown');
  return contents[0].text;
};

test('resources/list gives portable-doc://rules and one resource per rule; the template names {id}', async () => {
  const client = await connect();
  try {
    const uris = (await client.listResources()).resources.map((r) => r.uri);
    assert.ok(uris.includes('portable-doc://rules'));
    for (const rule of RULES) assert.ok(uris.includes(`portable-doc://rules/${rule}`), rule);
    const { resourceTemplates } = await client.listResourceTemplates();
    assert.deepEqual(resourceTemplates.map((t) => t.uriTemplate), ['portable-doc://rules/{id}']);
  } finally {
    await client.close();
  }
});

test('portable-doc://rules gives one line per rule with its id and meaning', async () => {
  const client = await connect();
  try {
    const lines = (await read(client, 'portable-doc://rules')).split('\n').filter((l) => l.startsWith('- '));
    assert.equal(lines.length, RULES.length);
    RULES.forEach((rule, i) => assert.ok(lines[i].startsWith(`- [${rule}](portable-doc://rules/${rule}): ${LINT_RULES[rule][0]}`), lines[i]));
  } finally {
    await client.close();
  }
});

test('portable-doc://rules/long-sentence gives its meaning, example, fix and the maxSentenceWords option from the metadata', async () => {
  const client = await connect();
  try {
    const text = await read(client, 'portable-doc://rules/long-sentence');
    const [short, help] = LINT_RULES['long-sentence'];
    assert.ok(text.startsWith(`# long-sentence\n\n${short}.`));
    assert.ok(text.includes(`**Fix:** ${help}`));
    assert.ok(text.includes('`portable-doc lint --fix` leaves it to you'));
    assert.ok(text.includes(JSON.stringify({ blocks: LINT_EXAMPLES['long-sentence'].fails }, null, 2)));
    assert.ok(text.includes(JSON.stringify({ blocks: LINT_EXAMPLES['long-sentence'].fixed }, null, 2)));
    assert.match(text, /`portable-doc lint doc\.json --max-sentence-words 10` prints:\n\n- `long-sentence` at `\/blocks\/0`: the sentence /);
    const [option] = LINT_OPTIONS['long-sentence'];
    assert.ok(text.includes('### `lint.maxSentenceWords`'));
    assert.ok(text.includes(option.meaning));
    assert.ok(text.includes(`- Type: ${option.type}`));
    assert.ok(text.includes(`- Default: ${option.default}`));
    assert.ok(text.includes(JSON.stringify({ lint: { maxSentenceWords: option.example } }, null, 2)));
  } finally {
    await client.close();
  }
});

test('every rule in lint-core has a resource with its meaning, fix and example', async () => {
  const client = await connect();
  try {
    for (const rule of RULES) {
      const text = await read(client, `portable-doc://rules/${rule}`);
      assert.ok(text.startsWith(`# ${rule}\n\n${LINT_RULES[rule][0]}.`), rule);
      assert.ok(text.includes(`**Fix:** ${LINT_RULES[rule][1]}`), rule);
      assert.ok(text.includes(`- \`${rule}\` at `), `${rule}: its example's problem`);
      assert.ok(text.includes('## Options'), rule);
    }
  } finally {
    await client.close();
  }
});

test('an unknown rule id is resource-not-found naming the closest rule', async () => {
  const client = await connect();
  try {
    await assert.rejects(client.readResource({ uri: 'portable-doc://rules/long-sentense' }), (e) => e.code === -32002 && e.message.includes('portable-doc://rules/long-sentence'));
    await assert.rejects(client.readResource({ uri: 'portable-doc://rules/zzzzzzzzzz' }), (e) => e.code === -32002 && e.message.includes('portable-doc://rules lists them'));
  } finally {
    await client.close();
  }
});

test('MCP lint problems carry their rule\'s uri, one doc and docs', async () => {
  const client = await connect();
  try {
    const doc = { blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] }, { type: 'heading', level: 4, content: [{ type: 'text', value: 'Spring' }] }] };
    const one = (await client.callTool({ name: 'lint', arguments: { doc } })).structuredContent.problems;
    assert.deepEqual(one.map((p) => [p.rule, p.uri]), [['heading-jump', 'portable-doc://rules/heading-jump']]);
    const many = (await client.callTool({ name: 'lint', arguments: { docs: [{ name: 'a.json', doc }] } })).structuredContent.docs[0].problems;
    assert.deepEqual(many.map((p) => p.uri), ['portable-doc://rules/heading-jump']);
    await read(client, one[0].uri);
  } finally {
    await client.close();
  }
});
