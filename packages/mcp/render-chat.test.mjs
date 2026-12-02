import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toChatMessages } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

const DOC = {
  blocks: [
    { id: 'h', type: 'heading', level: 2, text: 'Release notes' },
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, { type: 'text', value: 'the notes', marks: [{ type: 'link', href: 'https://example.com/notes' }] }] },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render lists slack and discord among its formats', () => {
  const format = TOOLS.find((t) => t.name === 'render').inputSchema.properties.format;
  assert.ok(format.enum.includes('slack') && format.enum.includes('discord'), format.enum.join(', '));
});

test('format slack gives { messages } in mrkdwn, a link as <url|words>', async () => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'slack' });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  assert.deepEqual(reply.structuredContent, { messages: ['*Release notes*\n\nRead <https://example.com/notes|the notes>'] });
});

test('format discord cuts a long doc into messages under 2000 characters, no fence cut', async () => {
  const code = { id: 'c', type: 'code', value: Array.from({ length: 200 }, (_, i) => `echo "step ${i} of the harbour run"`).join('\n') };
  const doc = { blocks: [...DOC.blocks, code] };
  const reply = await callTool({}, 'render', { doc, format: 'discord' });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const { messages } = reply.structuredContent;
  assert.deepEqual(messages, toChatMessages(doc, { flavor: 'discord' }));
  assert.ok(messages.length > 1);
  for (const m of messages) {
    assert.ok(m.length <= 2000, `a message of ${m.length}`);
    assert.equal(m.split('\n').filter((l) => l.startsWith('```')).length % 2, 0, m.slice(0, 200));
  }
  assert.ok(messages[0].startsWith('**Release notes**\n\nRead [the notes](<https://example.com/notes>)'));
});

test('a text-only option with format slack or discord is InvalidParams', async () => {
  for (const format of ['slack', 'discord']) {
    await assert.rejects(callTool({}, 'render', { doc: DOC, format, width: 72 }), invalid(new RegExp(`width applies only to format text, not ${format}$`)));
    await assert.rejects(callTool({}, 'render', { doc: DOC, format, links: 'inline' }), invalid(new RegExp(`links applies only to format markdown or text, not ${format}$`)));
  }
});
