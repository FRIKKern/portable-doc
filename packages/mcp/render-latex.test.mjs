// SPDX-License-Identifier: Apache-2.0
// render with format latex: the article portable-doc render --format latex prints, body: true for a
// preamble of your own, section and omit_types as the other text formats take them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toLatex } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cli', 'bin', 'portable-doc.mjs');
const DOC = {
  title: 'Field notes & costs',
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Intro' },
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Costs rose 5% for item_2 at ' }, { type: 'text', value: 'the site', marks: [{ type: 'link', href: 'https://example.com/site' }] }] },
    { id: 'install', type: 'heading', level: 2, text: 'Install' },
    { id: 'run', type: 'code', language: 'sh', value: 'npm install portable-doc' },
    { id: 'q', type: 'paragraph', content: [{ type: 'text', value: 'Then run it.' }] },
    { id: 'end', type: 'heading', level: 2, text: 'After' },
    { id: 'r', type: 'paragraph', content: [{ type: 'text', value: 'Done.' }] },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const latex = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'latex', ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  assert.deepEqual(Object.keys(reply.structuredContent), ['latex']);
  return reply.structuredContent.latex;
};

test('render lists latex among its formats and takes body', () => {
  const { properties } = TOOLS.find((t) => t.name === 'render').inputSchema;
  assert.ok(properties.format.enum.includes('latex'));
  assert.equal(properties.body.type, 'boolean');
});

test('format latex gives { latex }, the article portable-doc render --format latex prints for the same doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-render-latex-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify(DOC));
    const cli = spawnSync(process.execPath, [bin, 'render', file, '--format', 'latex'], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    const got = await latex({});
    assert.equal(got, cli.stdout);
    assert.equal(got, toLatex(DOC));
    assert.match(got, /^\\documentclass\{article\}/);
    assert.match(got, /\\title\{Field notes \\& costs\}/);
    assert.match(got, /5\\% for item\\_2/);
    assert.match(got, /\\end\{document\}\n$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('body: true gives the blocks alone, with no preamble or documentclass', async () => {
  const got = await latex({ body: true });
  assert.equal(got, toLatex(DOC, { body: true }));
  assert.doesNotMatch(got, /\\documentclass|\\begin\{document\}|\\maketitle/);
  assert.match(got, /\\section\{Intro\}/);
  assert.equal(await latex({ body: false }), toLatex(DOC), 'body: false is the whole article');
});

test('section #install gives only that heading and the blocks under it', async () => {
  const got = await latex({ section: '#install', body: true });
  assert.equal(got, toLatex({ ...DOC, blocks: DOC.blocks.slice(2, 5) }, { body: true }));
  assert.match(got, /Install/);
  assert.match(got, /npm install portable-doc/);
  assert.doesNotMatch(got, /Intro|After|Done\./);
});

test('omit_types leaves those blocks out at any depth', async () => {
  const got = await latex({ omit_types: ['code'] });
  assert.doesNotMatch(got, /npm install portable-doc|lstlisting/);
  assert.match(got, /Then run it\./);
  // A callout's body (a LaTeX form) and a section block (its plain text) hold a code block each.
  const code = (value) => ({ type: 'code', value });
  const nested = [
    { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body: [code('hidden_one()'), { type: 'paragraph', text: 'kept one' }] } },
    { type: 'section', blocks: [{ type: 'paragraph', text: 'kept two' }, code('hidden_two()')] },
  ];
  const reply = await callTool({}, 'render', { doc: nested, format: 'latex', body: true, omit_types: ['code'] });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  assert.equal(reply.structuredContent.latex, toLatex(nested, { body: true, omitTypes: ['code'] }));
  assert.doesNotMatch(reply.structuredContent.latex, /hidden/);
  assert.match(reply.structuredContent.latex, /kept one[\s\S]*kept two/);
});

test('a doc that does not validate is refused as the other formats refuse it', async () => {
  const broken = { blocks: [{ type: 'heading', level: 9, text: 'x' }] };
  const asLatex = await callTool({}, 'render', { doc: broken, format: 'latex' });
  const asMarkdown = await callTool({}, 'render', { doc: broken, format: 'markdown' });
  assert.equal(asLatex.isError, true);
  assert.deepEqual(asLatex.structuredContent, asMarkdown.structuredContent);
  assert.match(asLatex.structuredContent.error, /does not validate/);
});

test('body with another format, a body that is not true or false, and html options with latex are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', body: true }), invalid(/body applies only to format latex, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', body: 'yes' }), invalid(/body must be true or false/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', standalone: true }), invalid(/standalone applies only to format html, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', links: 'notes' }), invalid(/links applies only to format markdown or text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', width: 72 }), invalid(/width applies only to format text, not latex/));
});
