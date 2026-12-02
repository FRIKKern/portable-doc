// render's section and omit_types: one heading's part of a doc in every format, the reader's
// too, and block types left out of Markdown and text at any depth.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';
import { FAKE_TOKEN, readerHtml, startFakeReader } from './test/fake-reader.mjs';

// Synthetic: three sections; Install holds a code block nested in a section block.
const para = (id, text) => ({ id, type: 'paragraph', text });
const h2 = (id, text) => ({ id, type: 'heading', level: 2, text });
const NESTED = { id: 'box', type: 'section', blocks: [para('p-box', 'Run this first.'), { id: 'run', type: 'code', value: 'make tide' }] };
const INSTALL = [{ type: 'heading', level: 2, text: 'Install' }, para('p2', 'Fetch the charts.'), NESTED];
const DOC = { title: 'Harbour guide', blocks: [h2('intro', 'Intro'), para('p1', 'Tides turn twice a day.'), ...INSTALL, h2('faq', 'Questions'), para('p3', 'Ask the harbour master.')] };
const PART = { title: 'Harbour guide', blocks: INSTALL };

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const ok = async (args, config = {}) => {
  const reply = await callTool(config, 'render', { doc: DOC, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};

test('render lists section and omit_types', () => {
  const { section, omit_types } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.equal(section.type, 'string');
  assert.equal(omit_types.type, 'array');
});

test("section '#install' gives Markdown and text of that section only", async () => {
  const { markdown } = await ok({ format: 'markdown', section: '#install' });
  assert.equal(markdown, toMarkdown(PART));
  assert.match(markdown, /Fetch the charts\./);
  assert.doesNotMatch(markdown, /Tides turn|Ask the harbour/);
  const { text } = await ok({ format: 'text', section: '#install' });
  assert.equal(text, toPlainText(PART));
  assert.doesNotMatch(text, /Tides turn|Ask the harbour/);
  // The anchor without its #, and the JSON pointer, name the same section.
  assert.equal((await ok({ format: 'markdown', section: 'install' })).markdown, markdown);
  assert.equal((await ok({ format: 'markdown', section: '/blocks/2' })).markdown, markdown);
});

test('section gives the local html of that section', async () => {
  const { html } = await ok({ section: '#install' });
  assert.equal(html, (await ok({ doc: PART })).html);
  assert.doesNotMatch(html, /Tides turn|Ask the harbour/);
});

test("with BARKPARK_URL set, the reader is sent only the section's blocks", async () => {
  // The fake reader serves golden blocks only, so this doc is made of them.
  const golden = (name) => JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${name}.golden.json`, import.meta.url), 'utf8')).input;
  const tail = [{ id: 'path', ...golden('heading') }, { id: 'body', ...golden('paragraph') }];
  const doc = { blocks: [{ id: 'top', ...golden('heading') }, { id: 'rule', ...golden('divider') }, ...tail] };
  const reader = await startFakeReader();
  try {
    const { html } = await ok({ doc, section: 'path' }, { base: reader.base, token: FAKE_TOKEN, timeoutMs: 5000 });
    assert.equal(html, readerHtml(tail));
    assert.notEqual(html, readerHtml(doc.blocks));
  } finally {
    await reader.close();
  }
});

test("omit_types ['code'] drops a nested code block from Markdown and text", async () => {
  assert.match((await ok({ format: 'markdown' })).markdown, /make tide/);
  const { markdown } = await ok({ format: 'markdown', omit_types: ['code'] });
  assert.equal(markdown, toMarkdown(DOC, { omitTypes: ['code'] }));
  assert.doesNotMatch(markdown, /make tide/);
  assert.match(markdown, /Run this first\./);
  const { text } = await ok({ format: 'text', section: '#install', omit_types: ['code'] });
  assert.equal(text, toPlainText(PART, { omitTypes: ['code'] }));
  assert.doesNotMatch(text, /make tide/);
});

test("section 'nope' is InvalidParams worded as the section tool's", async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', section: 'nope' }), invalid(/no top-level block "nope"; section takes a top-level heading's id, anchor or \/blocks\/<n>/));
  await assert.rejects(callTool({}, 'section', { doc: DOC, id: 'nope' }), invalid(/no top-level block "nope"; section takes a top-level heading's id, anchor or \/blocks\/<n>/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, section: 'p1' }), invalid(/"p1" is a block of type "paragraph", not a heading/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, section: '' }), invalid(/section must be a heading id/));
});

test('section with round-trip, and omit_types with round-trip or html, are InvalidParams naming the option', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', mode: 'round-trip', section: '#install' }), invalid(/section applies only to mode readable, not round-trip/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', mode: 'round-trip', omit_types: ['code'] }), invalid(/omit_types applies only to mode readable, not round-trip/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, omit_types: ['code'] }), invalid(/omit_types applies only to format markdown, text, latex, confluence or docx, not html/));
});

test('an omit_types entry that is not a block type is InvalidParams naming the closest one', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'text', omit_types: ['cod'] }), invalid(/omit_types holds "cod", not a block type; Did you mean code\?/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'text', omit_types: 'code' }), invalid(/omit_types must be an array of block types/));
});
