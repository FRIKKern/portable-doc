import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { blockDetail, listBlocks, loadCatalog } from './catalog.js';
import { CODES } from '@portable-doc/validate';
import { RULES } from '../cli/lint-core.js';
import { createServer } from './index.js';

const catalog = loadCatalog();

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  return client;
}

test('lists codes and one resource per block type', async () => {
  assert.equal(catalog.error, undefined);
  const client = await connect();
  try {
    assert.ok(client.getServerCapabilities().resources);
    const { resources } = await client.listResources();
    const types = listBlocks(catalog).blocks.map((b) => b.type);
    assert.ok(types.length > 0);
    assert.deepEqual(resources.map((r) => r.uri), ['portable-doc://codes', 'portable-doc://schema', ...['guide', 'changelog', 'meeting'].map((n) => `portable-doc://templates/${n}`), ...types.map((t) => `portable-doc://blocks/${t}`), ...CODES.map((c) => `portable-doc://codes/${c}`), 'portable-doc://rules', ...RULES.map((r) => `portable-doc://rules/${r}`)]);
    for (const r of resources) assert.equal(r.mimeType, r.uri.startsWith('portable-doc://rules') ? 'text/markdown' : 'application/json');
    const read = await client.readResource({ uri: 'portable-doc://codes' });
    const { codes } = JSON.parse(read.contents[0].text);
    assert.deepEqual(codes.map((c) => c.code).sort(), [...CODES].sort());
    assert.match(codes.find((c) => c.code === 'not_a_doc').refusedWhen, /blocks array/);
  } finally {
    await client.close();
  }
});

test('reading portable-doc://blocks/callout gives its fields', async () => {
  const client = await connect();
  try {
    const uri = 'portable-doc://blocks/callout';
    const { contents } = await client.readResource({ uri });
    assert.equal(contents.length, 1);
    assert.equal(contents[0].uri, uri);
    assert.equal(contents[0].mimeType, 'application/json');
    const detail = JSON.parse(contents[0].text);
    assert.deepEqual(detail, JSON.parse(JSON.stringify(blockDetail(catalog, 'callout'))));
    const names = detail.fields.map((f) => f.name);
    for (const name of ['tone', 'title', 'content']) assert.ok(names.includes(name), `callout has ${name}`);
  } finally {
    await client.close();
  }
});

test('an unknown resource uri is InvalidParams naming it', async () => {
  const client = await connect();
  try {
    for (const uri of ['portable-doc://blocks/no-such-type', 'portable-doc://nope', 'https://example.com/codes']) {
      await assert.rejects(client.readResource({ uri }), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(uri));
    }
  } finally {
    await client.close();
  }
});
