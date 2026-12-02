import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { links } from '../cli/commands/links.js';
import { TOOLS, callTool } from './tools.js';

const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
// /b is seen first and used once; /a three times, once nested in a callout's body.
const doc = {
  blocks: [
    { type: 'paragraph', content: [link('/b', 'Bee')] },
    { type: 'paragraph', content: [link('/a', 'One')] },
    { type: 'callout', slots: { body: [{ type: 'paragraph', content: [{ type: 'link', href: '/a', children: [{ type: 'text', value: 'Two' }] }] }] } },
    { type: 'paragraph', content: [link('/a', 'Three')] },
  ],
};

test('links takes an optional boolean by_address', () => {
  const tool = TOOLS.find((t) => t.name === 'links');
  assert.equal(tool.inputSchema.properties.by_address.type, 'boolean');
  assert.deepEqual(tool.inputSchema.required, []); // doc, or docs with check: the handler asks for one
});

test('by_address: true lists each address once, most used first, with its count and pointers', async () => {
  const reply = await callTool({}, 'links', { doc, by_address: true });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.deepEqual(out, {
    addresses: [
      { href: '/a', count: 3, paths: ['/blocks/1', '/blocks/2/slots/body/0', '/blocks/3'] },
      { href: '/b', count: 1, paths: ['/blocks/0'] },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'links', { doc: doc.blocks, by_address: true })).structuredContent, out);
});

test('ties keep the order first seen, and a doc without links gives no addresses', async () => {
  const tied = { blocks: [{ type: 'paragraph', content: [link('/z', 'Z'), { type: 'text', value: ' ' }, link('/y', 'Y')] }] };
  assert.deepEqual((await callTool({}, 'links', { doc: tied, by_address: true })).structuredContent.addresses.map((g) => g.href), ['/z', '/y']);
  assert.deepEqual((await callTool({}, 'links', { doc: { blocks: [] }, by_address: true })).structuredContent, { addresses: [] });
});

test('without by_address, or with false, the reply is the links list as before', async () => {
  const plain = { links: links(doc.blocks) };
  assert.deepEqual((await callTool({}, 'links', { doc })).structuredContent, plain);
  assert.deepEqual((await callTool({}, 'links', { doc, by_address: false })).structuredContent, plain);
});

test('a by_address that is not true or false is InvalidParams', async () => {
  for (const by_address of ['yes', 1, null]) {
    await assert.rejects(callTool({}, 'links', { doc, by_address }), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, e.message);
      assert.match(e.message, /by_address must be true or false/);
      return true;
    });
  }
});
