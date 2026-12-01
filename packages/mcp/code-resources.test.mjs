import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { codeDetail } from '../cli/commands/codes.js';
import { createServer } from './index.js';

const URI = 'portable-doc://codes/duplicate_block_id';

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  return client;
}

test('resources/list gives portable-doc://codes/<code> after the codes table', async () => {
  const client = await connect();
  try {
    const { resources } = await client.listResources();
    const uris = resources.map((r) => r.uri);
    assert.ok(uris.indexOf(URI) > uris.indexOf('portable-doc://codes'));
    const listed = resources.find((r) => r.uri === URI);
    assert.equal(listed.name, 'codes/duplicate_block_id');
    assert.equal(listed.mimeType, 'application/json');
  } finally {
    await client.close();
  }
});

test('reading portable-doc://codes/duplicate_block_id gives what codeDetail gives: meaning, example and fix', async () => {
  const client = await connect();
  try {
    const { contents } = await client.readResource({ uri: URI });
    assert.equal(contents.length, 1);
    assert.equal(contents[0].uri, URI);
    assert.equal(contents[0].mimeType, 'application/json');
    const detail = JSON.parse(contents[0].text);
    assert.deepEqual(detail, JSON.parse(JSON.stringify(codeDetail('duplicate_block_id'))));
    assert.equal(detail.example.errors[0].code, 'duplicate_block_id');
    assert.match(detail.fix, /own id/);
  } finally {
    await client.close();
  }
});

test('an unknown code resource is InvalidParams naming it', async () => {
  const client = await connect();
  try {
    const uri = 'portable-doc://codes/nope';
    await assert.rejects(client.readResource({ uri }), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(uri));
  } finally {
    await client.close();
  }
});
