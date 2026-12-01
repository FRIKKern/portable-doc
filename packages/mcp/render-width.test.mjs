import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toPlainText } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

// Synthetic prose, long enough to wrap many times.
const long = 'The quick brown fox jumps over the lazy dog while the night is still young and calm. '.repeat(4).trim();
const inline = (value) => [{ type: 'text', value }];
const DOC = { blocks: [{ id: 'p', type: 'paragraph', content: inline(long) }, { id: 'l', type: 'list', ordered: false, items: [inline(long), inline('short')] }] };
const lines = (s) => s.replace(/\n$/, '').split('\n');
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render lists width as an integer from 20 to 1000', () => {
  const width = TOOLS.find((t) => t.name === 'render').inputSchema.properties.width;
  assert.equal(width.type, 'integer');
  assert.equal(width.minimum, 20);
  assert.equal(width.maximum, 1000);
});

test('text with width 30 has no line over 30 cells', async () => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'text', width: 30 });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const { text } = reply.structuredContent;
  assert.ok(lines(text).length > 4, 'it wraps');
  for (const l of lines(text)) assert.ok([...l].length <= 30, `too wide: ${JSON.stringify(l)}`);
  assert.equal(text, toPlainText(DOC, { width: 30 }));
});

test('text with width 72 is what toPlainText gives, and no width leaves it unwrapped', async () => {
  const wrapped = (await callTool({}, 'render', { doc: DOC, format: 'text', width: 72 })).structuredContent.text;
  assert.equal(wrapped, toPlainText(DOC, { width: 72 }));
  const plain = (await callTool({}, 'render', { doc: DOC, format: 'text' })).structuredContent.text;
  assert.equal(plain, toPlainText(DOC));
  assert.notEqual(plain, wrapped);
});

test('width with format html is InvalidParams', async () => {
  for (const format of ['html', 'markdown']) {
    await assert.rejects(callTool({}, 'render', { doc: DOC, format, width: 72 }), invalid(new RegExp(`width applies only to format text, not ${format}$`)));
  }
  await assert.rejects(callTool({}, 'render', { doc: DOC, width: 72 }), invalid(/width applies only to format text, not html$/));
});

test('width out of range or not a whole number is InvalidParams naming 20 and 1000', async () => {
  for (const width of [19, 1001, 0, -5, 72.5, '72', null, true]) {
    await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'text', width }), invalid(/width must be a whole number from 20 to 1000/), `width ${JSON.stringify(width)}`);
  }
  for (const width of [20, 1000]) assert.equal((await callTool({}, 'render', { doc: DOC, format: 'text', width })).isError, undefined);
});
