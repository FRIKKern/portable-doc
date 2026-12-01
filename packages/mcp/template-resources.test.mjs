import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { TEMPLATES } from '../cli/templates.js';
import { createServer } from './index.js';

const URIS = ['guide', 'changelog', 'meeting'].map((name) => `portable-doc://templates/${name}`);

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  return client;
}

test('resources/list gives the three template uris right after schema', async () => {
  const client = await connect();
  try {
    const { resources } = await client.listResources();
    assert.deepEqual(resources.slice(1, 5).map((r) => r.uri), ['portable-doc://schema', ...URIS]);
    for (const r of resources.slice(2, 5)) {
      assert.equal(r.mimeType, 'application/json');
      assert.match(r.description, /new --template/);
    }
  } finally {
    await client.close();
  }
});

test('each template resource reads as the starter new --template writes, and it validates', async () => {
  const client = await connect();
  try {
    for (const name of Object.keys(TEMPLATES)) {
      const uri = `portable-doc://templates/${name}`;
      const { contents } = await client.readResource({ uri });
      assert.equal(contents.length, 1);
      assert.equal(contents[0].uri, uri);
      assert.equal(contents[0].mimeType, 'application/json');
      const doc = JSON.parse(contents[0].text);
      assert.deepEqual(doc, TEMPLATES[name].make('Untitled'));
      assert.equal(doc.title, 'Untitled');
      const check = validate(doc);
      assert.equal(check.ok, true, JSON.stringify(check.errors));
    }
  } finally {
    await client.close();
  }
});

test('an unknown template is InvalidParams naming it', async () => {
  const client = await connect();
  try {
    for (const uri of ['portable-doc://templates/nope', 'portable-doc://templates/', 'portable-doc://templates/toString']) {
      await assert.rejects(client.readResource({ uri }), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(uri) && e.message.includes('portable-doc://templates/<name>'));
    }
  } finally {
    await client.close();
  }
});
