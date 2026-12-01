import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';
import { renderHtml, standalonePage, stylesheet } from '../cli/shared.js';
import { FAKE_TOKEN, readerHtml, startFakeReader } from './test/fake-reader.mjs';

const golden = (name) => JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${name}.golden.json`, import.meta.url), 'utf8')).input;
const DOC = { title: ' Harbour notes ', blocks: [{ id: 'h', ...golden('heading') }, { id: 'c', ...golden('callout') }] };

test('render lists standalone as a boolean, false by default', () => {
  const standalone = TOOLS.find((t) => t.name === 'render').inputSchema.properties.standalone;
  assert.equal(standalone.type, 'boolean');
  assert.equal(standalone.default, false);
});

test('standalone page starts with <!doctype html> and holds the title', async () => {
  const reply = await callTool({}, 'render', { doc: DOC, standalone: true });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  const { html } = reply.structuredContent;
  assert.ok(html.startsWith('<!doctype html>\n'));
  assert.match(html, /<title>Harbour notes<\/title>/);
  // The same page portable-doc render --standalone writes, the stylesheet inline.
  const css = stylesheet();
  assert.ok(css);
  assert.equal(html, standalonePage({ title: 'Harbour notes', css, body: (await renderHtml(DOC, { headingIds: true })).html }));
  assert.ok(html.includes(String(css).slice(0, 200)));
});

test('a doc with no string title is titled PortableDoc', async () => {
  for (const doc of [DOC.blocks, { title: '  ', blocks: DOC.blocks }, { title: 5, blocks: DOC.blocks }]) {
    const { html } = (await callTool({}, 'render', { doc, format: 'html', standalone: true })).structuredContent;
    assert.match(html, /<title>PortableDoc<\/title>/);
  }
});

test('standalone: false gives the html alone, as before', async () => {
  const plain = (await callTool({}, 'render', { doc: DOC })).structuredContent;
  assert.deepEqual((await callTool({}, 'render', { doc: DOC, standalone: false })).structuredContent, plain);
  assert.ok(!plain.html.startsWith('<!doctype'));
});

test('standalone with format text is InvalidParams', async () => {
  for (const format of ['text', 'markdown']) {
    await assert.rejects(callTool({}, 'render', { doc: DOC, format, standalone: true }), (e) => e.code === ErrorCode.InvalidParams && e.message.endsWith(`standalone applies only to format html, not ${format}`));
  }
  await assert.rejects(callTool({}, 'render', { doc: DOC, standalone: 'yes' }), (e) => e.code === ErrorCode.InvalidParams && /standalone must be true or false/.test(e.message));
});

test("with BARKPARK_URL set, the reader's html is wrapped in the same page", async () => {
  const reader = await startFakeReader();
  try {
    const reply = await callTool({ base: reader.base, token: FAKE_TOKEN, timeoutMs: 5000 }, 'render', { doc: DOC, standalone: true });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    const body = `<div class="bp-paper-surface">${readerHtml(DOC.blocks)}</div>\n`;
    assert.equal(reply.structuredContent.html, standalonePage({ title: 'Harbour notes', css: stylesheet(), body }));
  } finally {
    await reader.close();
  }
});
