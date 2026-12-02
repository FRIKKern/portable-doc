import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toEmailHtml, toPlainText } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

const LONG = 'Every week the team writes down what shipped, what broke and what comes next, so a reader who missed the standups still knows where things stand.';
const DOC = {
  title: 'Weekly  notes',
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'This week' },
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: LONG + ' ' }, { type: 'text', value: 'the docs', marks: [{ type: 'link', href: 'https://example.com/docs' }] }] },
    { id: 'next', type: 'heading', level: 2, text: 'Next' },
    { id: 'q', type: 'paragraph', content: [{ type: 'text', value: 'More soon.' }] },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render lists email among its formats', () => {
  const format = TOOLS.find((t) => t.name === 'render').inputSchema.properties.format;
  assert.ok(format.enum.includes('email'));
});

test('format email gives inline-styled html, the text part wrapped at 72 with link notes, and the title as subject', async () => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'email' });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const { html, text, subject } = reply.structuredContent;
  assert.equal(html, toEmailHtml(DOC));
  assert.match(html, /^<div style="max-width:600px;/);
  assert.doesNotMatch(html, /class=/);
  assert.equal(text, toPlainText(DOC, { width: 72, links: 'notes' }));
  assert.ok(text.split('\n').every((line) => line.length <= 72), text);
  assert.match(text, /docs\s+\[1\]/);
  assert.match(text, /\[1\] https:\/\/example\.com\/docs/);
  assert.equal(subject, 'Weekly notes');
});

test('format email without a title takes its first heading as subject, else PortableDoc', async () => {
  const subject = async (doc) => (await callTool({}, 'render', { doc, format: 'email' })).structuredContent.subject;
  assert.equal(await subject({ blocks: DOC.blocks }), 'This week');
  assert.equal(await subject(DOC.blocks.slice(1)), 'Next');
  assert.equal(await subject([DOC.blocks[3]]), 'PortableDoc');
});

test('format email with section renders only that section', async () => {
  const cut = { title: DOC.title, blocks: DOC.blocks.slice(2) };
  const { html, text } = (await callTool({}, 'render', { doc: DOC, format: 'email', section: '#next' })).structuredContent;
  assert.equal(html, toEmailHtml(cut));
  assert.equal(text, toPlainText(cut, { width: 72, links: 'notes' }));
});

test('standalone, links and heading_offset with format email are InvalidParams naming what applies', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'email', standalone: true }), invalid(/standalone applies only to format html, not email; email takes only section/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'email', links: 'notes' }), invalid(/links applies only to format markdown or text, not email; .*links as notes$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'email', heading_offset: 1 }), invalid(/heading_offset applies only to format markdown, not email/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'email', width: 72 }), invalid(/width applies only to format text, not email$/));
});

test('a broken doc with format email is a tool error with the errors', async () => {
  const reply = await callTool({}, 'render', { doc: { blocks: [{ type: 'heading', level: 9, text: 'x' }] }, format: 'email' });
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent.errors.map((e) => e.code), ['value_not_allowed']);
});
