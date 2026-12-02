import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toChatMessages } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

const DOC = { blocks: [{ id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'the docs', marks: [{ type: 'link', href: 'https://example.com/docs' }] }] }] };
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render lists slack and discord among its formats', () => {
  const format = TOOLS.find((t) => t.name === 'render').inputSchema.properties.format;
  assert.ok(format.enum.includes('slack') && format.enum.includes('discord'));
});

test('format slack and discord give { messages }, as toChatMessages writes them', async () => {
  for (const flavor of ['slack', 'discord']) {
    const reply = await callTool({}, 'render', { doc: DOC, format: flavor });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    assert.deepEqual(reply.structuredContent, { messages: toChatMessages(DOC, { flavor }) });
  }
  const { messages } = (await callTool({}, 'render', { doc: DOC, format: 'slack' })).structuredContent;
  assert.deepEqual(messages, ['<https://example.com/docs|the docs>']);
});

test('width, links and mode with a chat format are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'slack', width: 72 }), invalid(/width applies only to format text, not slack$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'discord', links: 'notes' }), invalid(/links applies only to format markdown or text, not discord$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'slack', mode: 'readable' }), invalid(/mode applies only to format markdown, not slack$/));
});
