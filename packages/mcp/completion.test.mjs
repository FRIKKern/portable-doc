import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CompleteResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { blockSchema } from '@portable-doc/validate';
import { RULES } from './lint-options.js';
import { MAX_VALUES, matching } from './completion.js';
import { createServer } from './index.js';
import { TOOLS } from './tools.js';

describe('completion/complete', () => {
  let client;
  before(async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'test', version: '0.0.0' });
    await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  });
  after(() => client.close());

  const ask = async (ref, name, value) => (await client.request({ method: 'completion/complete', params: { ref, argument: { name, value } } }, CompleteResultSchema)).completion;
  const tool = (name, arg, value) => ask({ type: 'ref/tool', name }, arg, value);

  test('the server advertises completions', () => {
    assert.ok(client.getServerCapabilities().completions);
  });

  test('render format "ma" offers markdown and man, from the formats table', async () => {
    const got = await tool('render', 'format', 'ma');
    assert.deepEqual([...got.values].sort(), ['man', 'markdown']);
    assert.equal(got.total, 2);
    assert.equal(got.hasMore, false);
  });

  test('case does not matter, and an exact match comes first', async () => {
    assert.deepEqual((await tool('render', 'format', 'MA')).values.sort(), ['man', 'markdown']);
    assert.equal((await tool('render', 'format', 'text')).values[0], 'text');
  });

  test('lint rule "long" offers long-paragraph and long-sentence, for only and ignore, and check rule', async () => {
    for (const arg of ['only', 'ignore']) assert.deepEqual((await tool('lint', arg, 'long')).values.sort(), ['long-paragraph', 'long-sentence']);
    assert.deepEqual((await tool('check', 'rule', 'long')).values.sort(), ['long-paragraph', 'long-sentence']);
    assert.deepEqual((await tool('lint', 'only', '')).values, RULES);
  });

  test('blocks type "cal" offers callout, from the block types; find and replace type too', async () => {
    for (const name of ['blocks', 'find', 'replace']) assert.ok((await tool(name, 'type', 'cal')).values.includes('callout'), name);
    const all = await tool('blocks', 'type', '');
    for (const type of [...Object.keys(blockSchema.definitions.blocks), ...Object.keys(blockSchema.definitions.aliases)]) assert.ok(all.values.includes(type), type);
  });

  test('an enum argument offers its matching values: profile, view, import format, explain code', async () => {
    assert.deepEqual((await tool('lint', 'profile', 's')).values, ['strict']);
    assert.deepEqual((await tool('check', 'profile', '')).values, ['relaxed', 'strict']);
    assert.deepEqual((await tool('diff', 'view', 'm')).values, ['markdown']);
    assert.ok((await tool('import', 'format', 'do')).values.includes('docx'));
    assert.deepEqual((await tool('explain', 'code', 'dup')).values, ['duplicate_block_id']);
  });

  test('every enum argument of every tool completes to its whole enum from an empty value', async () => {
    for (const t of TOOLS) {
      for (const [name, arg] of Object.entries(t.inputSchema.properties)) {
        const want = (arg.enum ?? arg.items?.enum)?.filter((v) => typeof v === 'string');
        if (want) assert.deepEqual((await tool(t.name, name, '')).values, want, `${t.name} ${name}`);
      }
    }
  });

  test('an unknown tool, prompt or argument gives an empty list, not an error', async () => {
    const empty = { values: [], total: 0, hasMore: false };
    assert.deepEqual(await tool('render', 'no_such_arg', ''), empty);
    assert.deepEqual(await tool('no_such_tool', 'format', ''), empty);
    assert.deepEqual(await tool('render', 'doc', ''), empty);
    assert.deepEqual(await ask({ type: 'ref/prompt', name: 'no_such_prompt' }, 'doc', ''), empty);
    assert.deepEqual(await ask({ type: 'ref/prompt', name: 'translate_doc' }, 'language', 'No'), empty);
    assert.deepEqual(await ask({ type: 'ref/resource', uri: 'portable-doc://codes/{code}' }, 'code', ''), empty);
  });
});

test('over 100 matches gives the first 100, the total and hasMore', () => {
  const values = Array.from({ length: 150 }, (_, i) => `v${String(i).padStart(3, '0')}`);
  const got = matching(values, 'V');
  assert.equal(got.values.length, MAX_VALUES);
  assert.equal(got.values[0], 'v000');
  assert.equal(got.total, 150);
  assert.equal(got.hasMore, true);
  assert.deepEqual(matching(values, 'v14'), { values: values.slice(140), total: 10, hasMore: false });
});
