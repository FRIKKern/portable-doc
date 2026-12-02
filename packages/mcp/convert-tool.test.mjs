// SPDX-License-Identifier: Apache-2.0
// The convert tool gives, for text in an import format, what portable-doc convert writes for the same
// file in a render format, a binary one as base64, with import's notices; an unknown from or to is
// InvalidParams naming the formats, and nothing is fetched, not even with BARKPARK_URL set. Synthetic texts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-convert-'));
// Every call here runs with fetch stubbed: convert must never ask the network.
const realFetch = globalThis.fetch;
let fetches = 0;
globalThis.fetch = async () => {
  fetches += 1;
  throw new Error('convert must not fetch');
};
after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const MARKDOWN = '# Harbour guide\n\nTides turn **twice** a day; see [the tables](https://example.com/tides).\n\n## Install\n\n- Fetch the charts\n- Read them\n\n```sh\nmake tide\n```\n';
const HTML = '<html lang="en"><head><title>Harbour</title></head><body><article><h1>Harbour</h1><p>Read <a href="https://example.com/more">more</a> &amp; <em>wait</em>.</p><ul><li>one</li><li>two</li></ul></article></body></html>';

const io = () => {
  const out = { stdout: '', stderr: '' };
  return { out, io: { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: false } };
};

/** Runs portable-doc with these words in a fresh folder holding `file` with `text`; gives that folder. */
async function cli(file, text, ...runs) {
  const dir = fs.mkdtempSync(path.join(tmp, 'cli-'));
  fs.writeFileSync(path.join(dir, file), text);
  for (const words of runs) {
    const { out, io: given } = io();
    assert.equal(await main(words.map((w) => (/^[a-z]+\.[a-z]+$/.test(w) ? path.join(dir, w) : w)), given), 0, out.stderr);
  }
  return dir;
}

const convert = async (args, config = {}) => {
  const reply = await callTool(config, 'convert', args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const importNotices = async (text, format) => (await callTool({}, 'import', { text, format })).structuredContent.notices;

test('convert is listed, local and read-only, takes text, from, to, ids and the render options', () => {
  const tool = TOOLS.find((t) => t.name === 'convert');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'from', 'to']);
  const render = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  const imp = TOOLS.find((t) => t.name === 'import').inputSchema.properties;
  assert.deepEqual(tool.inputSchema.properties.from.enum, imp.format.enum);
  assert.deepEqual(tool.inputSchema.properties.to.enum, render.format.enum);
  for (const key of Object.keys(render).filter((k) => k !== 'doc' && k !== 'format')) assert.deepEqual(tool.inputSchema.properties[key], render[key], key);
  assert.match(tool.description, /never fetches/);
});

test('from markdown to latex is what portable-doc convert doc.md doc.tex writes, with the import notices', async () => {
  const dir = await cli('doc.md', MARKDOWN, ['convert', 'doc.md', 'doc.tex']);
  const got = await convert({ text: MARKDOWN, from: 'markdown', to: 'latex' });
  assert.equal(got.latex, fs.readFileSync(path.join(dir, 'doc.tex'), 'utf8'));
  assert.deepEqual(got.notices, await importNotices(MARKDOWN, 'markdown'));
});

test('from html to rst is what portable-doc import doc.html then render --format rst writes, as convert runs them', async () => {
  const dir = await cli('doc.html', HTML, ['import', 'doc.html', '-o', 'doc.json'], ['render', 'doc.json', '--format', 'rst', '-o', 'doc.rst']);
  const got = await convert({ text: HTML, from: 'html', to: 'rst' });
  assert.equal(got.rst, fs.readFileSync(path.join(dir, 'doc.rst'), 'utf8'));
  assert.deepEqual(got.notices, await importNotices(HTML, 'html'));
});

test('to docx gives the base64 of the file portable-doc convert doc.md doc.docx writes, and its bytes', async () => {
  const dir = await cli('doc.md', MARKDOWN, ['convert', 'doc.md', 'doc.docx']);
  const written = fs.readFileSync(path.join(dir, 'doc.docx'));
  const got = await convert({ text: MARKDOWN, from: 'markdown', to: 'docx' });
  assert.ok(Buffer.from(got.docx, 'base64').equals(written), 'the same bytes');
  assert.equal(got.bytes, written.length);
});

test('render options pass on as render takes them, and one for another format is InvalidParams naming it', async () => {
  const dir = await cli('doc.md', MARKDOWN, ['convert', 'doc.md', 'doc.txt', '--width', '40']);
  assert.equal((await convert({ text: MARKDOWN, from: 'markdown', to: 'text', width: 40 })).text, fs.readFileSync(path.join(dir, 'doc.txt'), 'utf8'));
  await assert.rejects(callTool({}, 'convert', { text: MARKDOWN, from: 'markdown', to: 'latex', width: 40 }), (e) => e.code === ErrorCode.InvalidParams && /width/.test(e.message));
});

test('an unknown from or to is InvalidParams naming the formats', async () => {
  await assert.rejects(callTool({}, 'convert', { text: MARKDOWN, from: 'foo', to: 'latex' }), (e) => e.code === ErrorCode.InvalidParams && /^from must be one of markdown, html, notebook/.test(e.message) && /"foo"/.test(e.message));
  await assert.rejects(callTool({}, 'convert', { text: MARKDOWN, from: 'markdown', to: 'foo' }), (e) => e.code === ErrorCode.InvalidParams && /^to must be one of html, markdown/.test(e.message) && /docx/.test(e.message) && /"foo"/.test(e.message));
});

test('html is rendered locally even with BARKPARK_URL set, and nothing is fetched', async () => {
  const doc = (await callTool({}, 'import', { text: MARKDOWN, format: 'markdown' })).structuredContent.doc;
  const local = (await callTool({}, 'render', { doc, format: 'html' })).structuredContent;
  const got = await convert({ text: MARKDOWN, from: 'markdown', to: 'html' }, { base: 'https://reader.example.com', token: 'synthetic' });
  assert.equal(got.html, local.html);
  assert.equal(fetches, 0);
});
