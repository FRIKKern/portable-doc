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

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '..', 'cli', 'bin', 'portable-doc.mjs');
const DOC = {
  title: 'Costs & rates',
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Intro' },
    { id: 'p', type: 'paragraph', text: '50% of #3' },
    { id: 'eq', type: 'equation', display: true, tex: 'a^2 + b^2 = c^2' },
    { id: 'install', type: 'heading', level: 1, text: 'Install' },
    { id: 'c', type: 'code', lang: 'sh', code: 'npm i portable-doc' },
    { id: 'n', type: 'callout', tone: 'warning', text: 'Node 20 or newer', slots: { body: [{ id: 'cc', type: 'code', code: 'node -v' }] } },
  ],
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const latex = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'latex', ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent.latex;
};

test('render lists latex among its formats and takes body', () => {
  const props = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(props.format.enum.includes('latex'));
  assert.equal(props.body.type, 'boolean');
});

test('format latex gives { latex }, what portable-doc render --format latex prints for the same doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-render-latex-'));
  const file = path.join(dir, 'paper.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const printed = spawnSync(process.execPath, [cli, 'render', file, '--format', 'latex'], { encoding: 'utf8' });
  assert.equal(printed.status, 0, printed.stderr);
  const out = await latex({});
  assert.equal(out, printed.stdout);
  assert.ok(out.startsWith('\\documentclass{article}\n') && out.includes('\\title{Costs \\& rates}') && out.endsWith('\\end{document}\n'), out);
});

test('body: true gives the body alone, with no documentclass or preamble', async () => {
  const out = await latex({ body: true });
  assert.equal(out, toLatex(DOC, { body: true }));
  assert.ok(!out.includes('\\documentclass') && !out.includes('\\begin{document}'), out);
  assert.ok(out.includes('50\\% of \\#3'), out);
});

test('section #install gives only that section', async () => {
  const out = await latex({ section: '#install', body: true });
  assert.equal(out, toLatex(DOC.blocks.slice(3), { body: true }));
  assert.ok(out.includes('\\section{Install}') && !out.includes('Intro'), out);
});

test('omit_types leaves blocks of those types out at any depth', async () => {
  const out = await latex({ omit_types: ['code'], body: true });
  assert.ok(!out.includes('npm i') && !out.includes('node -v'), out);
  assert.ok(out.includes('Node 20 or newer'), out);
});

test('a doc that does not validate is the same tool error the other formats give', async () => {
  const broken = { blocks: [{ type: 'heading', level: 9 }] };
  const reply = await callTool({}, 'render', { doc: broken, format: 'latex' });
  const other = await callTool({}, 'render', { doc: broken, format: 'markdown' });
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent, other.structuredContent);
  assert.match(reply.structuredContent.error, /the doc does not validate/);
});

test('body on another format, and options latex does not take, are InvalidParams naming them', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', body: true }), invalid(/body applies only to format latex, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', body: 'yes' }), invalid(/body must be true or false/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', links: 'inline' }), invalid(/links applies only to format markdown or text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', standalone: true }), invalid(/standalone applies only to format html, not latex/));
});
