// render's slack and discord formats: { messages }, as toChatMessages writes them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toChatMessages } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const DOC = {
  blocks: [
    { id: 'h', type: 'heading', level: 2, text: 'Tides' },
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, link('the guide', 'https://example.com/guide'), { type: 'text', value: '.' }] },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render lists slack and discord as formats', () => {
  const { format } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(format.enum.includes('slack') && format.enum.includes('discord'), format.enum.join(', '));
});

test('format slack and discord give { messages }, as toChatMessages writes them', async () => {
  for (const flavor of ['slack', 'discord']) {
    const reply = await callTool({}, 'render', { doc: DOC, format: flavor });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    assert.deepEqual(reply.structuredContent, { messages: toChatMessages(DOC, { flavor }) });
  }
  const { messages } = (await callTool({}, 'render', { doc: DOC, format: 'slack' })).structuredContent;
  assert.deepEqual(messages, ['*Tides*\n\nRead <https://example.com/guide|the guide>.']);
});

test('width, links, mode and standalone with a chat format are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'slack', width: 72 }), invalid(/width applies only to format text, not slack$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'discord', links: 'notes' }), invalid(/links applies only to format markdown or text, not discord$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'discord', mode: 'readable' }), invalid(/mode applies only to format markdown, not discord$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'slack', standalone: true }), invalid(/standalone applies only to format html, not slack$/));
});
