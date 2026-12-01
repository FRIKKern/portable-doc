import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

// Synthetic doc: a heading and two paragraphs whose links share one address.
const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', attrs: { href } }] });
const t = (value) => ({ type: 'text', value });
const DOC = {
  blocks: [
    { id: 'h', type: 'heading', level: 1, text: 'Start here' },
    { id: 'a', type: 'paragraph', content: [t('Read '), link('the docs', 'https://example.com'), t(' and '), link('the guide', 'https://example.org/guide')] },
    { id: 'b', type: 'paragraph', content: [t('Again: '), link('docs', 'https://example.com'), t('.')] },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const rendered = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};

test('render lists links and heading_offset', () => {
  const { links, heading_offset } = TOOLS.find((x) => x.name === 'render').inputSchema.properties;
  assert.deepEqual(links.enum, ['inline', 'reference', 'notes']);
  assert.equal(heading_offset.type, 'integer');
  assert.equal(heading_offset.minimum, 0);
  assert.equal(heading_offset.maximum, 5);
});

test("markdown with links 'reference' is toMarkdown's reference links", async () => {
  const { markdown } = await rendered({ format: 'markdown', links: 'reference' });
  assert.equal(markdown, toMarkdown(DOC, { links: 'reference' }));
  assert.match(markdown, /\[the docs\]\[1\]/);
  assert.match(markdown, /\n\[1\]: https:\/\/example\.com\n/);
});

test('heading_offset 1 turns # into ##', async () => {
  const { markdown } = await rendered({ format: 'markdown', heading_offset: 1 });
  assert.equal(markdown, toMarkdown(DOC, { headingOffset: 1 }));
  assert.match(markdown, /^## Start here\n/);
});

test("text with links 'notes' is toPlainText's numbered notes, width too", async () => {
  assert.equal((await rendered({ format: 'text', links: 'notes' })).text, toPlainText(DOC, { links: 'notes' }));
  assert.match(toPlainText(DOC, { links: 'notes' }), /the docs \[1\]/);
  assert.equal((await rendered({ format: 'text', links: 'notes', width: 30 })).text, toPlainText(DOC, { links: 'notes', width: 30 }));
});

test('no options render as before', async () => {
  assert.equal((await rendered({ format: 'markdown' })).markdown, toMarkdown(DOC));
  assert.equal((await rendered({ format: 'text' })).text, toPlainText(DOC));
});

test('an option for the wrong format is InvalidParams naming it', async () => {
  const refused = [
    [{ format: 'text', heading_offset: 1 }, /heading_offset applies only to format markdown, not text$/],
    [{ heading_offset: 1 }, /heading_offset applies only to format markdown, not html$/],
    [{ format: 'markdown', links: 'notes' }, /links notes does not apply to format markdown/],
    [{ format: 'text', links: 'reference' }, /links reference does not apply to format text/],
    [{ links: 'inline' }, /links applies only to format markdown or text, not html$/],
    [{ format: 'markdown', mode: 'round-trip', links: 'reference' }, /links does not apply with mode round-trip$/],
    [{ format: 'markdown', mode: 'round-trip', heading_offset: 1 }, /heading_offset does not apply with mode round-trip$/],
  ];
  for (const [args, pattern] of refused) await assert.rejects(callTool({}, 'render', { doc: DOC, ...args }), invalid(pattern), JSON.stringify(args));
});

test('a bad value is InvalidParams naming the range', async () => {
  for (const heading_offset of [-1, 6, 1.5, '1', null]) {
    await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', heading_offset }), invalid(/heading_offset must be a whole number from 0 to 5$/));
  }
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'text', links: 'footnotes' }), invalid(/links must be one of inline, reference, notes$/));
});
