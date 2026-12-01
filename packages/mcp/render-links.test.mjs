import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

// Synthetic doc: a heading and a paragraph with one link.
const DOC = {
  blocks: [
    { id: 'h', type: 'heading', level: 1, content: [{ type: 'text', value: 'Notes' }] },
    {
      id: 'p',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Read ' },
        { type: 'text', value: 'the guide', marks: [{ type: 'link', href: 'https://example.com/guide' }] },
        { type: 'text', value: ' first.' },
      ],
    },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const render = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};

test('render lists links and heading_offset', () => {
  const { links, heading_offset } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.deepEqual(links.enum, ['inline', 'reference', 'notes']);
  assert.equal(heading_offset.type, 'integer');
  assert.equal(heading_offset.minimum, 0);
  assert.equal(heading_offset.maximum, 5);
});

test("markdown with links 'reference' is toMarkdown's reference links", async () => {
  const { markdown } = await render({ format: 'markdown', links: 'reference' });
  assert.equal(markdown, toMarkdown(DOC, { links: 'reference' }));
  assert.notEqual(markdown, toMarkdown(DOC));
  assert.match(markdown, /\[1\]: https:\/\/example\.com\/guide/);
});

test('heading_offset 1 turns # into ##', async () => {
  const { markdown } = await render({ format: 'markdown', heading_offset: 1 });
  assert.equal(markdown, toMarkdown(DOC, { headingOffset: 1 }));
  assert.match(markdown, /^## Notes$/m);
  assert.doesNotMatch(markdown, /^# Notes$/m);
});

test("text with links 'notes' is toPlainText's numbered notes", async () => {
  const { text } = await render({ format: 'text', links: 'notes' });
  assert.equal(text, toPlainText(DOC, { links: 'notes' }));
  assert.match(text, /\[1\] https:\/\/example\.com\/guide/);
  const wrapped = await render({ format: 'text', links: 'notes', width: 40 });
  assert.equal(wrapped.text, toPlainText(DOC, { links: 'notes', width: 40 }));
});

test('without links or heading_offset nothing changes', async () => {
  assert.equal((await render({ format: 'markdown' })).markdown, toMarkdown(DOC));
  assert.equal((await render({ format: 'text' })).text, toPlainText(DOC));
});

test('heading_offset with format text or html is InvalidParams', async () => {
  for (const format of ['text', 'html']) {
    await assert.rejects(callTool({}, 'render', { doc: DOC, format, heading_offset: 1 }), invalid(new RegExp(`heading_offset applies only to format markdown, not ${format}$`)));
  }
});

test('links with format html, or the other format\'s value, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, links: 'reference' }), invalid(/links applies only to format markdown or text, not html$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', links: 'notes' }), invalid(/links for format markdown must be 'inline' or 'reference'$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'text', links: 'reference' }), invalid(/links for format text must be 'inline' or 'notes'$/));
});

test('links or heading_offset with mode round-trip is InvalidParams', async () => {
  const base = { doc: DOC, format: 'markdown', mode: 'round-trip' };
  await assert.rejects(callTool({}, 'render', { ...base, links: 'reference' }), invalid(/links does not apply with mode round-trip$/));
  await assert.rejects(callTool({}, 'render', { ...base, heading_offset: 1 }), invalid(/heading_offset does not apply with mode round-trip$/));
});

test('heading_offset out of range is InvalidParams naming 0 and 5', async () => {
  for (const heading_offset of [-1, 6, 1.5, '1', null]) {
    await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', heading_offset }), invalid(/heading_offset must be a whole number from 0 to 5$/));
  }
});
