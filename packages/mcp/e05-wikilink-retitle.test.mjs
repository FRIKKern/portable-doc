// E05, title changes after Markdown import. Exercise the real MCP handlers
// and check both rendered formats against literals. This does not exercise
// keyboard input, the clipboard or live decorations in the mounted editor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from './index.js';

async function connect(t) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'e05', version: '1.0.0' });
  const server = createServer({});
  t.after(() => Promise.all([client.close(), server.close()]));
  await server.connect(serverSide);
  await client.connect(clientSide);
  // Count actual server replies after initialization, not calls to our helper.
  const sent = t.mock.method(serverSide, 'send');
  const call = async (name, args) => {
    const reply = await client.callTool({ name, arguments: args });
    assert.equal(reply.isError, undefined, name);
    return reply.structuredContent;
  };

  return { call, sent };
}

test('E05 a renamed title stays live without turning plain wikilinks into aliases', { timeout: 5000 }, async (t) => {
  const { call, sent } = await connect(t);
  const imported = await call('import_markdown', { markdown: '[[Plan]] and [[Plan|the plan]]' });
  assert.deepEqual(imported.notices, []);
  const target = { title: 'Plan', blocks: [{ type: 'heading', level: 1, text: 'Plan' }] };
  const renamed = await call('rename_doc', {
    docs: [{ name: 'target.json', doc: target }, { name: 'notes.json', doc: imported.doc }],
    from: 'target.json', title: 'Roadmap',
  });
  // rename_doc also retitles the target's matching plain h1.
  assert.deepEqual(renamed.docs[0].doc, {
    title: 'Roadmap', blocks: [{ type: 'heading', level: 1, text: 'Roadmap' }],
  }, 'renamed target and matching heading');
  const doc = renamed.docs[1].doc;
  const markdown = await call('render', { doc, format: 'markdown' });
  const plain = await call('render', { doc, format: 'text' });
  assert.equal(sent.mock.callCount(), 4, 'four MCP tool replies');
  assert.deepEqual(sent.mock.calls.map(({ arguments: [message] }) => message.result.structuredContent),
    [imported, renamed, markdown, plain], 'results came from the server');
  assert.deepEqual(markdown, { markdown: '[[Roadmap]] and [[Roadmap|the plan]]\n' });
  assert.deepEqual(plain, { text: 'Roadmap and the plan\n' });
});

test('E05 an alias matching the intermediate title survives a second rename', { timeout: 5000 }, async (t) => {
  const { call, sent } = await connect(t);
  const imported = await call('import_markdown', { markdown: '[[Plan]] and [[Plan|Roadmap]] and [[Plan|Plan]]' });
  const first = await call('rename_doc', {
    docs: [{ name: 'target.json', doc: { title: 'Plan', blocks: [] } }, { name: 'notes.json', doc: imported.doc }],
    from: 'target.json', title: 'Roadmap',
  });
  const next = await call('rename_doc', { docs: first.docs, from: 'target.json', title: 'Timeline' });
  const rendered = await call('render', { doc: next.docs[1].doc, format: 'markdown' });
  assert.equal(sent.mock.callCount(), 4);
  assert.deepEqual(rendered, { markdown: '[[Timeline]] and [[Timeline|Roadmap]] and [[Timeline]]\n' });
  assert.equal(first.docs[1].doc.blocks[0].content[2].alias, 'Roadmap');
});
