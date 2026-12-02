// MCP render with format latex: the article portable-doc render --format latex prints, its body alone, a section, omit_types.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cli', 'bin', 'portable-doc.mjs');
const DOC = {
  title: 'A paper',
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Intro' },
    { id: 'p', type: 'paragraph', text: '50% of #3 & more' },
    { id: 'install', type: 'heading', level: 2, text: 'Install' },
    { id: 'c', type: 'code', lang: 'bash', code: 'npm i portable-doc' },
    { id: 'callout', type: 'callout', tone: 'note', slots: { body: [{ id: 'nested', type: 'code', code: 'nested code' }, { id: 'kept', type: 'paragraph', text: 'Kept words' }] } },
    { id: 'eq', type: 'equation', display: true, tex: 'a^2 + b^2 = c^2' },
    { id: 'end', type: 'heading', level: 2, text: 'End' },
    { id: 'q', type: 'paragraph', text: 'Last words' },
  ],
};
const latex = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'latex', ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  assert.deepEqual(Object.keys(reply.structuredContent), ['latex']);
  return reply.structuredContent.latex;
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render lists latex among its formats and takes body', () => {
  const props = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(props.format.enum.includes('latex'));
  assert.equal(props.body.type, 'boolean');
});

test('format latex equals portable-doc render --format latex for the same doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-render-latex-'));
  const file = path.join(dir, 'paper.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const cli = spawnSync(process.execPath, [bin, 'render', file, '--format', 'latex'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  const got = await latex({});
  assert.equal(got, cli.stdout);
  assert.ok(got.startsWith('\\documentclass{article}\n'), got);
  assert.ok(got.includes('\\title{A paper}') && got.includes('50\\% of \\#3 \\& more'), got);
});

test('body: true gives only the body, with no documentclass or preamble', async () => {
  const body = await latex({ body: true });
  assert.doesNotMatch(body, /\\documentclass|\\begin\{document\}|\\usepackage/);
  assert.ok((await latex({})).includes(body.trimEnd()), 'the body is the article\'s body');
  assert.equal(await latex({ body: false }), await latex({}));
});

test('section #install gives only that heading and the blocks under it', async () => {
  const cut = await latex({ section: '#install', body: true });
  assert.match(cut, /Install/);
  assert.match(cut, /npm i portable-doc/);
  assert.doesNotMatch(cut, /Intro|Last words|\{End\}/);
});

test('omit_types leaves those blocks out at any depth', async () => {
  const kept = await latex({ omit_types: ['code'], body: true });
  assert.doesNotMatch(kept, /npm i portable-doc|nested code/);
  assert.match(kept, /Kept words/);
  assert.match(kept, /a\^2 \+ b\^2 = c\^2/);
});

test('a doc that does not validate gets the refusal the other formats give', async () => {
  const broken = { blocks: [{ type: 'heading', level: 9, text: 'x' }] };
  const reply = await callTool({}, 'render', { doc: broken, format: 'latex' });
  const md = await callTool({}, 'render', { doc: broken, format: 'markdown' });
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent, md.structuredContent);
  assert.match(reply.structuredContent.error, /does not validate/);
});

test('options of other formats, and body elsewhere, are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', body: true }), invalid(/body applies only to format latex, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', body: 'yes' }), invalid(/body must be true or false/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', width: 72 }), invalid(/width applies only to format text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', links: 'notes' }), invalid(/links applies only to format markdown or text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', mode: 'round-trip' }), invalid(/mode applies only to format markdown, not latex/));
});
