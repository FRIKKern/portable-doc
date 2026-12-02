// SPDX-License-Identifier: Apache-2.0
// The convert tool gives, for text in an import format, what portable-doc convert writes for the same
// file in a render format, binary formats as base64, and fetches nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { FORMATS } from './tools/import.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-convert-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic samples.
const MARKDOWN = '# Harbour guide\n\nTides turn **twice** a day. See [the charts](https://example.com/charts).\n\n- one\n- two\n\n```sh\nmake tide\n```\n';
const HTML = '<html lang="en"><head><title>Harbour</title></head><body><article><h1>Hello</h1><p>Read <a href="https://example.com/more">more</a>.</p><ul><li>one</li><li>two</li></ul></article></body></html>';

const call = (args) => callTool({}, 'convert', args);
const ok = async (args) => {
  const reply = await call(args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

/** What portable-doc convert <input> <output> writes, as bytes. */
async function cli(input, text, output) {
  const dir = fs.mkdtempSync(path.join(tmp, 'cli-'));
  fs.writeFileSync(path.join(dir, input), text);
  const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['convert', path.join(dir, input), path.join(dir, output)], io), 0);
  return fs.readFileSync(path.join(dir, output));
}

test('convert is listed, local and read-only, takes text, from and to, and render options', () => {
  const tool = TOOLS.find((t) => t.name === 'convert');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'from', 'to']);
  assert.deepEqual(tool.inputSchema.properties.from.enum, Object.keys(FORMATS));
  assert.deepEqual(tool.inputSchema.properties.to.enum, TOOLS.find((t) => t.name === 'render').inputSchema.properties.format.enum);
  for (const key of ['section', 'width', 'omit_types', 'man_section']) assert.ok(Object.hasOwn(tool.inputSchema.properties, key), key);
  assert.equal(Object.hasOwn(tool.inputSchema.properties, 'doc'), false);
});

test('from markdown to latex equals portable-doc convert a.md a.tex', async () => {
  const { latex, notices } = await ok({ text: MARKDOWN, from: 'markdown', to: 'latex' });
  assert.equal(latex, (await cli('a.md', MARKDOWN, 'a.tex')).toString('utf8'));
  assert.ok(Array.isArray(notices));
});

test('from html to rst equals portable-doc convert page.html page.rst', async () => {
  const { rst } = await ok({ text: HTML, from: 'html', to: 'rst' });
  assert.equal(rst, (await cli('page.html', HTML, 'page.rst')).toString('utf8'));
});

test('to docx gives the base64 of the file portable-doc convert a.md a.docx writes', async () => {
  const { docx, bytes } = await ok({ text: MARKDOWN, from: 'markdown', to: 'docx' });
  const written = await cli('a.md', MARKDOWN, 'a.docx');
  assert.ok(Buffer.from(docx, 'base64').equals(written), 'the same bytes');
  assert.equal(bytes, written.length);
});

test("render options pass through as render takes them, and one for another format is render's InvalidParams", async () => {
  const { doc } = (await callTool({}, 'import', { text: MARKDOWN, format: 'markdown' })).structuredContent;
  const want = (await callTool({}, 'render', { doc, format: 'text', width: 20 })).structuredContent.text;
  assert.equal((await ok({ text: MARKDOWN, from: 'markdown', to: 'text', width: 20 })).text, want);
  await assert.rejects(call({ text: MARKDOWN, from: 'markdown', to: 'latex', width: 40 }), invalid(/width applies only to format text/));
});

test('an unknown from or to is InvalidParams naming the formats', async () => {
  await assert.rejects(call({ text: 'x', from: 'foo', to: 'latex' }), invalid(/^from must be one of markdown, html, notebook, .*confluence; got "foo"$/));
  await assert.rejects(call({ text: 'x', from: 'markdown', to: 'pdf' }), invalid(/^to must be one of html, markdown, text, .*docx.*; got "pdf"$/));
});

test('nothing is fetched, not for html with links and images, nor with BARKPARK_URL set', async () => {
  const fetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error('convert fetched');
  };
  try {
    const { html } = await ok({ text: `${MARKDOWN}\n![chart](https://example.com/chart.png)\n`, from: 'markdown', to: 'html' });
    assert.match(html, /Harbour guide/);
    const reply = await callTool({ base: 'https://reader.example.com' }, 'convert', { text: HTML, from: 'html', to: 'html' });
    assert.equal(reply.isError, undefined);
  } finally {
    globalThis.fetch = fetch;
  }
  assert.equal(calls, 0);
});
