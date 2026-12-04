import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CompleteResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { listTypes } from '../cli/commands/types.js';
import { MAX_VALUES, matches } from './completion.js';
import { TOOLS, createServer } from './index.js';

const EMPTY = { values: [], total: 0, hasMore: false };
const props = (tool) => TOOLS.find((t) => t.name === tool).inputSchema.properties;

let client;
before(async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
});
after(() => client.close());

// A tool argument, as ref/tool; the SDK's client.complete takes only prompts and resources.
async function tool(name, arg, value) {
  const reply = await client.request({ method: 'completion/complete', params: { ref: { type: 'ref/tool', name }, argument: { name: arg, value } } }, CompleteResultSchema);
  return reply.completion;
}

test('the server advertises completions', () => {
  assert.deepEqual(client.getServerCapabilities().completions, {});
});

test('render format "ma" offers markdown and man, from the formats table', async () => {
  const got = await tool('render', 'format', 'ma');
  assert.ok(got.values.includes('markdown') && got.values.includes('man'), got.values.join());
  assert.ok(got.values.every((v) => v.startsWith('ma')));
  assert.equal(got.total, got.values.length);
  assert.equal(got.hasMore, false);
  assert.deepEqual((await tool('render', 'format', 'MA')).values, got.values, 'case is ignored');
  assert.deepEqual((await tool('render', 'format', '')).values, props('render').format.enum, 'nothing typed offers every format, in table order');
});

test('lint rule "long" offers long-paragraph and long-sentence, for only, ignore and check rule', async () => {
  assert.deepEqual((await tool('lint', 'only', 'long')).values, ['long-paragraph', 'long-sentence']);
  assert.deepEqual((await tool('lint', 'ignore', 'long')).values, ['long-paragraph', 'long-sentence']);
  const rule = (await tool('check', 'rule', 'long')).values;
  assert.ok(rule.includes('long-paragraph') && rule.includes('long-sentence'), rule.join());
});

test('blocks type "cal" offers callout, and every type and alias is offered', async () => {
  assert.ok((await tool('blocks', 'type', 'cal')).values.includes('callout'));
  const { blocks, aliases } = listTypes();
  const all = await tool('blocks', 'type', '');
  assert.equal(all.total, blocks.length + aliases.length);
  for (const t of blocks.concat(aliases)) assert.ok(all.values.includes(t.type), t.type);
});

test('an enum argument offers its matching values: profile, import format, view, a nested explain code', async () => {
  assert.deepEqual((await tool('check', 'profile', 's')).values, props('check').profile.enum.filter((v) => v.startsWith('s')));
  assert.deepEqual((await tool('import', 'format', '')).values, props('import').format.enum);
  assert.deepEqual((await tool('apply_ops', 'view', 'h')).values, ['html']);
  const codes = props('explain').errors.items.properties.code.enum;
  assert.deepEqual((await tool('explain', 'code', '')).values, codes);
  assert.deepEqual((await tool('convert', 'to', 'ma')).values, (await tool('render', 'format', 'ma')).values);
});

test('a value equal to the typed text comes first, then its own case, then other cases, each in table order', () => {
  assert.deepEqual(matches(['MARKER', 'markdown', 'Mark', 'other', 'mark'], 'mark').values, ['Mark', 'mark', 'markdown', 'MARKER']);
});

test(`over ${MAX_VALUES} matches gives the first ${MAX_VALUES} and sets hasMore`, () => {
  const values = Array.from({ length: MAX_VALUES + 50 }, (_, i) => `v${i}`);
  const got = matches(values, 'v');
  assert.deepEqual(got.values, values.slice(0, MAX_VALUES));
  assert.equal(got.total, MAX_VALUES + 50);
  assert.equal(got.hasMore, true);
  assert.equal(matches(values.slice(0, MAX_VALUES), 'v').hasMore, false);
});

test('an unknown tool, argument, prompt or ref gives an empty list, not an error', async () => {
  assert.deepEqual(await tool('render', 'nope', ''), EMPTY);
  assert.deepEqual(await tool('render', 'doc', ''), EMPTY);
  assert.deepEqual(await tool('no_such_tool', 'format', ''), EMPTY);
  assert.deepEqual((await client.complete({ ref: { type: 'ref/prompt', name: 'fix_doc' }, argument: { name: 'doc', value: '' } })).completion, EMPTY);
  assert.deepEqual((await client.complete({ ref: { type: 'ref/prompt', name: 'no_such_prompt' }, argument: { name: 'x', value: 'a' } })).completion, EMPTY);
  assert.deepEqual((await client.complete({ ref: { type: 'ref/resource', uri: 'portable-doc://codes/{code}' }, argument: { name: 'code', value: '' } })).completion, EMPTY);
});
