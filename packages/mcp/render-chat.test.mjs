import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toChatMessages } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

// Synthetic: a heading, a paragraph with a link, and code.
const DOC = {
  blocks: [
    { id: 'h', type: 'heading', level: 1, text: 'Harbour guide' },
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, { type: 'text', value: 'the tides', marks: [{ type: 'link', href: 'https://example.com/tides' }] }] },
    { id: 'c', type: 'code', value: 'npm run check' },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render lists format slack and discord', () => {
  const { format } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(format.enum.includes('slack') && format.enum.includes('discord'));
});

test('format slack and discord give { messages }, as toChatMessages writes them', async () => {
  for (const flavor of ['slack', 'discord']) {
    const reply = await callTool({}, 'render', { doc: DOC, format: flavor });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    assert.deepEqual(reply.structuredContent, { messages: toChatMessages(DOC, { flavor }) });
  }
  const { messages } = (await callTool({}, 'render', { doc: DOC, format: 'slack' })).structuredContent;
  assert.match(messages[0], /<https:\/\/example\.com\/tides\|the tides>/);
});

test('text-only options with a chat format are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'slack', width: 72 }), invalid(/width applies only to format text, not slack$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'discord', mode: 'round-trip' }), invalid(/mode applies only to format markdown, not discord/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'discord', links: 'notes' }), invalid(/links applies only to format markdown or text, not discord/));
});
