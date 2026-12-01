import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { docSchema } from '../cli/commands/schema.js';
import { createServer } from './index.js';

const URI = 'portable-doc://schema';

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  return client;
}

test('resources/list gives portable-doc://schema right after codes', async () => {
  const client = await connect();
  try {
    const { resources } = await client.listResources();
    assert.deepEqual(resources.slice(0, 2).map((r) => r.uri), ['portable-doc://codes', URI]);
    const listed = resources[1];
    assert.equal(listed.name, 'schema');
    assert.equal(listed.mimeType, 'application/json');
  } finally {
    await client.close();
  }
});

test('reading portable-doc://schema gives the doc JSON Schema portable-doc schema prints', async () => {
  const client = await connect();
  try {
    const { contents } = await client.readResource({ uri: URI });
    assert.equal(contents.length, 1);
    assert.equal(contents[0].uri, URI);
    assert.equal(contents[0].mimeType, 'application/json');
    const schema = JSON.parse(contents[0].text);
    assert.deepEqual(schema, JSON.parse(JSON.stringify(docSchema())));
    assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#');
    assert.equal(typeof schema.definitions.block, 'object');
  } finally {
    await client.close();
  }
});

test('an unknown resource uri names portable-doc://schema among the ones there are', async () => {
  const client = await connect();
  try {
    const uri = 'portable-doc://schemas';
    await assert.rejects(client.readResource({ uri }), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(uri) && e.message.includes(URI));
  } finally {
    await client.close();
  }
});
