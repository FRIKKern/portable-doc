import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

// Synthetic: a heading and a paragraph with two links, one address twice.
const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const DOC = {
  blocks: [
    { id: 'h', type: 'heading', level: 1, text: 'Harbour guide' },
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, link('the tides', 'https://example.com/tides'), { type: 'text', value: ' and ' }, link('the guide', 'https://example.org/guide'), { type: 'text', value: '.' }] },
    { id: 'q', type: 'paragraph', content: [{ type: 'text', value: 'Again: ' }, link('tides', 'https://example.com/tides')] },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const ok = async (args) => {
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

test("markdown with links 'reference' is toMarkdown's reference-link Markdown", async () => {
  const { markdown } = await ok({ format: 'markdown', links: 'reference' });
  assert.equal(markdown, toMarkdown(DOC, { links: 'reference' }));
  assert.match(markdown, /^\[1\]: https:\/\/example\.com\/tides$/m);
  assert.notEqual(markdown, toMarkdown(DOC));
});

test('heading_offset 1 turns # into ##', async () => {
  const { markdown } = await ok({ format: 'markdown', heading_offset: 1 });
  assert.equal(markdown, toMarkdown(DOC, { headingOffset: 1 }));
  assert.match(markdown, /^## Harbour guide$/m);
  assert.doesNotMatch(markdown, /^# /m);
});

test("text with links 'notes' is toPlainText's numbered link notes, and takes width too", async () => {
  const { text } = await ok({ format: 'text', links: 'notes' });
  assert.equal(text, toPlainText(DOC, { links: 'notes' }));
  assert.match(text, /^\[1\] https:\/\/example\.com\/tides$/m);
  const wrapped = await ok({ format: 'text', links: 'notes', width: 20 });
  assert.equal(wrapped.text, toPlainText(DOC, { links: 'notes', width: 20 }));
});

test("links 'inline' and heading_offset 0 give what no option gives", async () => {
  assert.equal((await ok({ format: 'markdown', links: 'inline', heading_offset: 0 })).markdown, toMarkdown(DOC));
  assert.equal((await ok({ format: 'text', links: 'inline' })).text, toPlainText(DOC));
});

test('an option for the wrong format, mode or value is InvalidParams naming it', async () => {
  const refuses = (args, pattern) => assert.rejects(callTool({}, 'render', { doc: DOC, ...args }), invalid(pattern));
  await refuses({ format: 'text', heading_offset: 1 }, /heading_offset applies only to format markdown, not text$/);
  await refuses({ heading_offset: 1 }, /heading_offset applies only to format markdown, not html$/);
  await refuses({ links: 'reference' }, /links applies only to format markdown or text, not html$/);
  await refuses({ format: 'text', links: 'reference' }, /links for format text must be 'inline' or 'notes'$/);
  await refuses({ format: 'markdown', links: 'notes' }, /links for format markdown must be 'inline' or 'reference'$/);
  await refuses({ format: 'markdown', mode: 'round-trip', links: 'reference' }, /links applies only to mode readable, not round-trip$/);
  await refuses({ format: 'markdown', mode: 'round-trip', heading_offset: 1 }, /heading_offset applies only to mode readable, not round-trip$/);
  for (const heading_offset of [-1, 6, 1.5, '1', null]) {
    await refuses({ format: 'markdown', heading_offset }, /heading_offset must be a whole number from 0 to 5$/);
  }
});

test("callouts 'mkdocs' is toMarkdown's MkDocs admonitions; another format, round-trip or value is InvalidParams", async () => {
  const doc = { blocks: [{ type: 'callout', tone: 'warning', title: 'Careful', content: [{ type: 'text', value: 'Back up first.' }] }] };
  const reply = await callTool({}, 'render', { doc, format: 'markdown', callouts: 'mkdocs' });
  assert.equal(reply.structuredContent.markdown, toMarkdown(doc, { callouts: 'mkdocs' }));
  assert.match(reply.structuredContent.markdown, /^!!! warning "Careful"$/m);
  const refuses = (args, pattern) => assert.rejects(callTool({}, 'render', { doc, ...args }), invalid(pattern));
  await refuses({ format: 'text', callouts: 'mkdocs' }, /callouts applies only to format markdown, not text$/);
  await refuses({ format: 'markdown', mode: 'round-trip', callouts: 'docusaurus' }, /callouts applies only to mode readable, not round-trip$/);
  await refuses({ format: 'markdown', callouts: 'hugo' }, /callouts must be 'label', 'github', 'mkdocs', 'docusaurus'$/);
});
