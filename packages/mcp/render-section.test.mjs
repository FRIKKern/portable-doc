import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: text(value) });
const h2 = (id, value) => ({ id, type: 'heading', level: 2, content: text(value) });
const code = { type: 'code', value: 'npm install portable-doc' };

// Synthetic: three sections, the middle one with a code block nested in a section block.
const install = [h2('install', 'Install'), para('Run the installer.'), { type: 'section', blocks: [para('From a shell:'), code] }];
const DOC = { title: 'Guide', blocks: [h2('intro', 'Intro'), para('Welcome.'), ...install, h2('faq', 'Questions'), para('Ask away.')] };
const CUT = { title: 'Guide', blocks: install };

const render = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render lists section and omit_types', () => {
  const { properties } = TOOLS.find((t) => t.name === 'render').inputSchema;
  assert.equal(properties.section.type, 'string');
  assert.equal(properties.omit_types.type, 'array');
});

test("section '#install' gives Markdown and text of that section only", async () => {
  const { markdown } = await render({ format: 'markdown', section: '#install' });
  assert.equal(markdown, toMarkdown(CUT));
  assert.match(markdown, /Run the installer/);
  assert.doesNotMatch(markdown, /Welcome|Ask away/);
  const { text: plain } = await render({ format: 'text', section: '#install' });
  assert.equal(plain, toPlainText(CUT));
  assert.doesNotMatch(plain, /Welcome|Ask away/);
  // Its id and its pointer name the same section.
  assert.equal((await render({ format: 'markdown', section: 'install' })).markdown, markdown);
  assert.equal((await render({ format: 'markdown', section: '/blocks/2' })).markdown, markdown);
});

test('section with local html gives the html of that section only', async () => {
  const { html } = await render({ section: '#install' });
  assert.equal(html, (await callTool({}, 'render', { doc: CUT })).structuredContent.html);
  assert.match(html, /Run the installer/);
  assert.doesNotMatch(html, /Welcome|Ask away/);
});

test("omit_types ['code'] drops a nested code block from Markdown and text", async () => {
  assert.match((await render({ format: 'markdown' })).markdown, /npm install/);
  const { markdown } = await render({ format: 'markdown', omit_types: ['code'] });
  assert.equal(markdown, toMarkdown(DOC, { omitTypes: ['code'] }));
  assert.doesNotMatch(markdown, /npm install/);
  assert.match(markdown, /From a shell/);
  const { text: plain } = await render({ format: 'text', section: 'install', omit_types: ['code'] });
  assert.doesNotMatch(plain, /npm install/);
  assert.doesNotMatch(plain, /Welcome/);
});

test('a wrong section or omit_types is InvalidParams naming the option', async () => {
  const call = (args) => callTool({}, 'render', { doc: DOC, ...args });
  await assert.rejects(call({ format: 'markdown', section: 'nope' }), invalid(/section: no block "nope"/));
  await assert.rejects(call({ format: 'markdown', section: '/blocks/1' }), invalid(/"\/blocks\/1" is a block of type "paragraph", not a heading/));
  await assert.rejects(call({ format: 'markdown', mode: 'round-trip', section: 'install' }), invalid(/section applies only to mode readable, not round-trip/));
  await assert.rejects(call({ omit_types: ['code'] }), invalid(/omit_types applies only to format markdown or text, not html/));
  await assert.rejects(call({ format: 'markdown', mode: 'round-trip', omit_types: ['code'] }), invalid(/omit_types applies only to mode readable, not round-trip/));
  await assert.rejects(call({ format: 'text', omit_types: ['cod'] }), invalid(/omit_types entry "cod" is not a block type; did you mean code\?/));
  await assert.rejects(call({ format: 'text', omit_types: 'code' }), invalid(/omit_types must be an array of block types/));
});
