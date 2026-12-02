// SPDX-License-Identifier: Apache-2.0
// render's format latex and confluence: the same text portable-doc render --format latex and
// --format confluence print, body: true for a preamble of your own, section and omit_types.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toConfluence, toLatex } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

// Synthetic: three sections; Install holds a code block inside a callout's body.
const para = (id, text) => ({ id, type: 'paragraph', text });
const h2 = (id, text) => ({ id, type: 'heading', level: 2, text });
const BOX = (body) => ({ id: 'box', type: 'callout', tone: 'info', text: 'Run this first.', slots: { body } });
const RUN = { id: 'run', type: 'code', lang: 'sh', value: 'make tide' };
const INSTALL = [h2('install', 'Install'), para('p2', 'Fetch the charts & tables.'), BOX([RUN, para('p-box', 'Then wait.')])];
const DOC = { title: 'Harbour guide', blocks: [h2('intro', 'Intro'), para('p1', 'Tides turn 50% of #days.'), ...INSTALL, h2('faq', 'Questions'), para('p3', 'Ask the harbour master.')] };

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cli', 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc render-latex-confluence-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const file = path.join(tmp, 'guide.json');
fs.writeFileSync(file, JSON.stringify(DOC));
/** What portable-doc render prints for DOC with these flags. */
function cli(...flags) {
  const r = spawnSync(process.execPath, [bin, 'render', file, ...flags], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const ok = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};

test('render lists latex and confluence among its formats, and body', () => {
  const { format, body } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(format.enum.includes('latex') && format.enum.includes('confluence'));
  assert.equal(body.type, 'boolean');
});

test('format latex gives { latex }, what portable-doc render --format latex prints', async () => {
  const { latex } = await ok({ format: 'latex' });
  assert.equal(latex, cli('--format', 'latex'));
  assert.equal(latex, toLatex(DOC));
  assert.ok(latex.startsWith('\\documentclass{article}\n'), latex);
  assert.ok(latex.includes('50\\% of \\#days'), latex);
});

test('body: true gives the body alone, with no documentclass, for a preamble of your own', async () => {
  const { latex } = await ok({ format: 'latex', body: true });
  assert.equal(latex, toLatex(DOC, { body: true }));
  assert.doesNotMatch(latex, /\\documentclass|\\begin\{document\}|\\end\{document\}/);
  assert.match(latex, /Fetch the charts \\& tables\./);
  assert.equal((await ok({ format: 'latex', body: false })).latex, toLatex(DOC));
});

test('format confluence gives { confluence }, what portable-doc render --format confluence prints', async () => {
  const { confluence } = await ok({ format: 'confluence' });
  assert.equal(confluence, cli('--format', 'confluence'));
  assert.equal(confluence, toConfluence(DOC));
  assert.match(confluence, /<h2>Install<\/h2>/);
  assert.match(confluence, /ac:name="code"/);
});

test("section '#install' cuts both, as render --section install does", async () => {
  const { latex } = await ok({ format: 'latex', section: '#install' });
  assert.equal(latex, cli('--format', 'latex', '--section', 'install'));
  assert.match(latex, /Fetch the charts/);
  assert.doesNotMatch(latex, /Tides turn|Ask the harbour/);
  const { confluence } = await ok({ format: 'confluence', section: '#install' });
  assert.equal(confluence, cli('--format', 'confluence', '--section', 'install'));
  assert.match(confluence, /Fetch the charts/);
  assert.doesNotMatch(confluence, /Tides turn|Ask the harbour/);
  assert.equal((await ok({ format: 'latex', body: true, section: 'install' })).latex, toLatex({ ...DOC, blocks: INSTALL }, { body: true }));
});

test('omit_types leaves those blocks out of LaTeX and Confluence at any depth', async () => {
  const without = { ...DOC, blocks: DOC.blocks.map((b) => (b.id === 'box' ? BOX([para('p-box', 'Then wait.')]) : b)) };
  const { latex } = await ok({ format: 'latex', omit_types: ['code'] });
  assert.equal(latex, toLatex(without));
  assert.doesNotMatch(latex, /make tide/);
  assert.match(latex, /Then wait\./);
  const { confluence } = await ok({ format: 'confluence', omit_types: ['code'] });
  assert.equal(confluence, toConfluence(without));
  assert.doesNotMatch(confluence, /make tide/);
  assert.match(confluence, /Then wait\./);
  // The doc sent is left as it was.
  assert.equal(DOC.blocks.find((b) => b.id === 'box').slots.body[0], RUN);
  assert.equal((await ok({ format: 'latex', omit_types: [] })).latex, toLatex(DOC));
});

test('body is for latex only, and true or false', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'confluence', body: true }), invalid(/body applies only to format latex, not confluence$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, body: true }), invalid(/body applies only to format latex, not html$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', body: 'yes' }), invalid(/body must be true or false/));
  for (const [key, value] of [['links', 'inline'], ['heading_offset', 1], ['callouts', 'github'], ['width', 72], ['standalone', true]]) {
    await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', [key]: value }), invalid(new RegExp(`^${key} applies only to `)), key);
    await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'confluence', [key]: value }), invalid(new RegExp(`^${key} applies only to `)), key);
  }
});

test('a broken doc with format latex or confluence is a tool error with the errors', async () => {
  for (const format of ['latex', 'confluence']) {
    const reply = await callTool({}, 'render', { doc: { blocks: [{ type: 'heading', level: 9, text: 'x' }] }, format });
    assert.equal(reply.isError, true, format);
    assert.match(reply.structuredContent.error, /does not validate/);
    assert.deepEqual(reply.structuredContent.errors.map((e) => e.code), ['value_not_allowed']);
  }
});
