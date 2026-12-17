// SPDX-License-Identifier: Apache-2.0
// The convert tool gives, for text in an import format, what portable-doc convert writes for the
// same file in a render format: the import and render tools' own work in one call, nothing fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { main } from '../cli/index.js';
import { FORMATS as FROM } from './tools/import.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-convert-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic texts.
const MARKDOWN = '---\ntitle: Harbour guide\n---\n# Harbour guide\n\nPack **water** and read the [tide tables](https://example.com/tides).\n\n## Install\n\n- one\n- two\n\n```sh\nmake tide\n```\n';
const HTML = '<html lang="en"><head><title>Page</title></head><body><article><h1>Hello</h1><p>Read <a href="https://example.com/more">more</a> and <em>this</em>.</p><ul><li>one</li><li>two</li></ul></article></body></html>';

const io = () => {
  const out = { stdout: '', stderr: '' };
  return { out, io: { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: false } };
};

/** Runs the CLI with `args` in a fresh folder holding `name` with `text`; gives that folder. */
async function cli(name, text, args) {
  const dir = fs.mkdtempSync(path.join(tmp, 'case-'));
  fs.writeFileSync(path.join(dir, name), text);
  const { out, io: streams } = io();
  assert.equal(await main(args.map((a) => (a.includes('.') ? path.join(dir, a) : a)), streams), 0, out.stderr);
  return dir;
}

const ok = async (args, config = {}) => {
  const reply = await callTool(config, 'convert', args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};

test('convert is listed, local and read-only, and takes text, from, to and the render options', () => {
  const tool = TOOLS.find((t) => t.name === 'convert');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['text', 'from', 'to']);
  assert.deepEqual(tool.inputSchema.properties.from.enum, Object.keys(FROM));
  const render = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.deepEqual(tool.inputSchema.properties.to.enum, render.format.enum);
  for (const key of Object.keys(render).filter((k) => k !== 'doc' && k !== 'format')) assert.ok(Object.hasOwn(tool.inputSchema.properties, key), key);
  assert.match(tool.description, /never fetches/);
});

test('from markdown to latex is what portable-doc convert a.md a.tex writes', async () => {
  const dir = await cli('a.md', MARKDOWN, ['convert', 'a.md', 'a.tex']);
  const { latex, notices } = await ok({ text: MARKDOWN, from: 'markdown', to: 'latex' });
  assert.equal(latex, fs.readFileSync(path.join(dir, 'a.tex'), 'utf8'));
  assert.ok(Array.isArray(notices));
});

test('from html to rst is what import page.html then render --format rst writes, the steps convert runs', async () => {
  // portable-doc convert tells rst by no file ending yet, so the CLI's two steps stand in for it.
  const dir = await cli('page.html', HTML, ['import', 'page.html', '-o', 'page.json']);
  const { out, io: streams } = io();
  assert.equal(await main(['render', path.join(dir, 'page.json'), '--format', 'rst', '-o', path.join(dir, 'page.rst')], streams), 0, out.stderr);
  const { rst } = await ok({ text: HTML, from: 'html', to: 'rst' });
  assert.equal(rst, fs.readFileSync(path.join(dir, 'page.rst'), 'utf8'));
});

test('to docx gives base64 of the bytes portable-doc convert a.md a.docx writes', async () => {
  const dir = await cli('a.md', MARKDOWN, ['convert', 'a.md', 'a.docx']);
  const { docx, bytes } = await ok({ text: MARKDOWN, from: 'markdown', to: 'docx' });
  const written = fs.readFileSync(path.join(dir, 'a.docx'));
  assert.equal(bytes, written.length);
  assert.ok(Buffer.from(docx, 'base64').equals(written));
});

test('render options pass through: width for text, as convert --width does', async () => {
  const dir = await cli('a.md', MARKDOWN, ['convert', 'a.md', 'a.txt', '--width', '30']);
  const { text } = await ok({ text: MARKDOWN, from: 'markdown', to: 'text', width: 30 });
  assert.equal(text, fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'));
  await assert.rejects(callTool({}, 'convert', { text: MARKDOWN, from: 'markdown', to: 'latex', width: 30 }), (e) => e.code === ErrorCode.InvalidParams && /width/.test(e.message));
});

test('an unknown from or to is InvalidParams naming the formats', async () => {
  await assert.rejects(callTool({}, 'convert', { text: '# a', from: 'foo', to: 'latex' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, /from must be one of/);
    for (const name of Object.keys(FROM)) assert.ok(e.message.includes(name), name);
    return true;
  });
  await assert.rejects(callTool({}, 'convert', { text: '# a', from: 'markdown', to: 'pdf' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    for (const name of ['markdown', 'latex', 'docx']) assert.ok(e.message.includes(name), name);
    return true;
  });
});

test('nothing is fetched, html included, even with a Barkpark reader set', async () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched += 1;
    throw new Error('the convert tool fetched');
  };
  try {
    const { html } = await ok({ text: HTML, from: 'html', to: 'html' }, { base: 'https://reader.example.com', token: 'synthetic' });
    assert.match(html, /Hello/);
    await ok({ text: MARKDOWN, from: 'markdown', to: 'markdown' }, { base: 'https://reader.example.com', token: 'synthetic' });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);
});

test('a text past the import budget, from markdown and from rst, answers within a CPU budget with the import_work_spent notice', async () => {
  const hostile = {
    markdown: `${'- '.repeat(100_000)}a0\n\nb0\n\n${'> '.repeat(300)}c0`,
    rst: `${'= '.repeat(8000)}=\n${'a\n'.repeat(8000)}`,
  };
  for (const [from, text] of Object.entries(hostile)) {
    const started = threadCpu();
    const { markdown, notices } = await ok({ text, from, to: 'markdown' });
    withinBudget(2000, threadMicrosSince(started), `convert from ${from}`);
    assert.equal(typeof markdown, 'string', from);
    assert.ok(notices.some((n) => n.code === 'import_work_spent' && n.rule === 'budget'), `${from}: ${JSON.stringify(notices).slice(0, 300)}`);
  }
});

test('from html to html, a page with a script tag and a javascript: link comes back with neither able to run', async () => {
  const page = '<html><head><script>alert(1)</script></head><body><h1>Tide</h1><script>alert(2)</script><p>Read the <a href="javascript:alert(3)">tides</a> first.</p></body></html>';
  const { html } = await ok({ text: page, from: 'html', to: 'html' });
  assert.match(html, /Tide/);
  assert.match(html, /tides/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /javascript:/i);
  assert.doesNotMatch(html, /alert/);
});
