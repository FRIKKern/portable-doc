// render's section and omit_types: one heading's part of a doc in every format, the reader's too,
// and block types left out at any depth for markdown and text. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';
import { FAKE_TOKEN, readerHtml, startFakeReader } from './test/fake-reader.mjs';

const text = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: text(value) });
const h2 = (id, value) => ({ id, type: 'heading', level: 2, content: text(value) });
const INSTALL = [
  h2('h-install', 'Install'),
  para('Run the setup once.'),
  { id: 'box', type: 'section', title: 'Shell', blocks: [para('Inside the box.'), { type: 'code', lang: 'sh', value: 'npm run setup' }] },
];
const DOC = { title: 'Harbour guide', blocks: [h2('h-intro', 'Intro'), para('Welcome aboard.'), ...INSTALL, h2('h-usage', 'Usage'), para('Open the app.')] };
const CUT = { ...DOC, blocks: INSTALL };

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const ok = async (args, config = {}) => {
  const reply = await callTool(config, 'render', { doc: DOC, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const onlyInstall = (out) => {
  for (const s of ['Install', 'Run the setup once.', 'Inside the box.', 'npm run setup']) assert.ok(out.includes(s), s);
  for (const s of ['Welcome aboard.', 'Usage', 'Open the app.']) assert.ok(!out.includes(s), s);
};

test('render lists section as a string and omit_types as an array of strings', () => {
  const { section, omit_types } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.equal(section.type, 'string');
  assert.deepEqual([omit_types.type, omit_types.items.type], ['array', 'string']);
});

test("section '#install' gives Markdown and text of that section only", async () => {
  const { markdown } = await ok({ format: 'markdown', section: '#install' });
  assert.equal(markdown, toMarkdown(CUT));
  onlyInstall(markdown);
  const { text: plain } = await ok({ format: 'text', section: '#install' });
  assert.equal(plain, toPlainText(CUT));
  onlyInstall(plain);
  // Its id and its pointer name the same section, with the other options too.
  assert.equal((await ok({ format: 'markdown', section: 'h-install', heading_offset: 1 })).markdown, toMarkdown(CUT, { headingOffset: 1 }));
  assert.equal((await ok({ format: 'text', section: '/blocks/2', width: 30 })).text, toPlainText(CUT, { width: 30 }));
});

test("section '#install' renders local html of that section only, standalone too", async () => {
  const { html } = await ok({ section: '#install' });
  assert.deepEqual({ html }, await ok({ doc: CUT }));
  onlyInstall(html);
  // A standalone page of it keeps the doc's title.
  const page = await ok({ section: 'install', standalone: true });
  assert.deepEqual(page, await ok({ doc: CUT, standalone: true }));
  assert.match(page.html, /<title>Harbour guide<\/title>/);
});

test('with BARKPARK_URL set, the reader is sent only the section', async () => {
  const golden = (name) => JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${name}.golden.json`, import.meta.url), 'utf8')).input;
  const blocks = [{ id: 'p', ...golden('paragraph') }, { id: 'h', ...golden('heading') }, { id: 'c', ...golden('code') }];
  const reader = await startFakeReader();
  try {
    const { html } = await ok({ doc: { blocks }, section: 'h' }, { base: reader.base, token: FAKE_TOKEN, timeoutMs: 5000 });
    assert.deepEqual(JSON.parse(reader.requests[0].body).blocks, blocks.slice(1));
    assert.equal(html, readerHtml(blocks.slice(1)));
  } finally {
    await reader.close();
  }
});

test("omit_types ['code'] drops a code block nested in a section, from Markdown and text", async () => {
  const { markdown } = await ok({ format: 'markdown', omit_types: ['code'] });
  assert.equal(markdown, toMarkdown(DOC, { omitTypes: ['code'] }));
  assert.ok(markdown.includes('Inside the box.') && !markdown.includes('npm run setup'), markdown);
  assert.ok(toMarkdown(DOC).includes('npm run setup'));
  const { text: plain } = await ok({ format: 'text', omit_types: ['code'], section: '#install' });
  assert.equal(plain, toPlainText(CUT, { omitTypes: ['code'] }));
  assert.ok(!plain.includes('npm run setup'), plain);
  assert.equal((await ok({ format: 'markdown', omit_types: [] })).markdown, toMarkdown(DOC));
});

test('a section that names no heading, and an option where it does not apply, are InvalidParams naming it', async () => {
  const refuses = (args, pattern) => assert.rejects(callTool({}, 'render', { doc: DOC, ...args }), invalid(pattern));
  await refuses({ format: 'markdown', section: 'nope' }, /no top-level block "nope"; section takes a top-level heading's id, anchor or \/blocks\/<n>$/);
  await refuses({ section: '/blocks/1' }, /"\/blocks\/1" is a block of type "paragraph", not a heading; section takes a top-level heading$/);
  await refuses({ section: '' }, /section must be a heading id/);
  await refuses({ format: 'markdown', mode: 'round-trip', section: '#install' }, /section applies only to mode readable, not round-trip$/);
  await refuses({ omit_types: ['code'] }, /omit_types applies only to format markdown or text, not html$/);
  await refuses({ format: 'markdown', mode: 'round-trip', omit_types: ['code'] }, /omit_types applies only to mode readable, not round-trip$/);
  await refuses({ format: 'text', omit_types: 'code' }, /omit_types must be an array of block types such as code$/);
  await refuses({ format: 'markdown', omit_types: ['paragraph', 'cod'] }, /omit_types: no block type "cod"; Did you mean "code"\?$/);
  await refuses({ format: 'markdown', omit_types: ['zzzzzzzz'] }, /omit_types: no block type "zzzzzzzz"; call blocks for the list$/);
});
