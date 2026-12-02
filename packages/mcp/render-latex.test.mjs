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
  title: 'Field notes',
  blocks: [
    { id: 'intro', type: 'heading', level: 2, text: 'Costs & rates' },
    { id: 'p', type: 'paragraph', text: '50% of #3' },
    { id: 'eq', type: 'equation', display: true, tex: 'a^2 + b^2 = c^2' },
    { id: 'install', type: 'heading', level: 2, text: 'Install' },
    { id: 'run', type: 'code', lang: 'sh', code: 'npm i portable-doc' },
    { id: 'after', type: 'paragraph', text: 'Then run it.' },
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

test('format latex gives { latex }, what portable-doc render --format latex prints for the same doc', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-latex-')), 'paper.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const cli = spawnSync(process.execPath, [bin, 'render', file, '--format', 'latex'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  const out = await latex({});
  assert.equal(out, cli.stdout);
  assert.equal(out, toLatex(DOC));
  assert.ok(out.startsWith('\\documentclass{article}\n'), out);
  assert.ok(out.includes('\\title{Field notes}') && out.includes('50\\% of \\#3'), out);
});

test('body: true gives the blocks alone, no documentclass; body: false the whole article', async () => {
  const body = await latex({ body: true });
  assert.equal(body, toLatex(DOC, { body: true }));
  assert.doesNotMatch(body, /\\documentclass|\\begin\{document\}|\\usepackage/);
  assert.match(body, /\\subsection\{Costs \\& rates\}/);
  assert.equal(await latex({ body: false }), toLatex(DOC));
});

test('section #install gives only that section; omit_types leaves those blocks out', async () => {
  const install = await latex({ section: '#install', body: true });
  assert.equal(install, toLatex(DOC.blocks.slice(3), { body: true }));
  assert.match(install, /Install/);
  assert.doesNotMatch(install, /Costs/);
  const nocode = await latex({ omit_types: ['code'], body: true });
  assert.equal(nocode, toLatex(DOC.blocks.filter((b) => b.type !== 'code'), { body: true }));
  assert.doesNotMatch(nocode, /npm i portable-doc/);
  const nested = [{ type: 'callout', tone: 'info', title: 'Note', slots: { body: [{ type: 'paragraph', text: 'kept' }, { type: 'code', code: 'gone()' }] } }];
  const reply = await callTool({}, 'render', { doc: nested, format: 'latex', omit_types: ['code'] });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  assert.doesNotMatch(reply.structuredContent.latex, /gone/);
});

test('body with another format, a body that is not true or false, and options latex does not take are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', body: true }), invalid(/body applies only to format latex, not markdown$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', body: 'yes' }), invalid(/body must be true or false/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', width: 72 }), invalid(/width applies only to format text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', links: 'notes' }), invalid(/links applies only to format markdown or text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', standalone: true }), invalid(/standalone applies only to format html, not latex/));
});

test('a doc that does not validate gives the same refusal as the other formats', async () => {
  const broken = { blocks: [{ type: 'heading', level: 9, text: 'x' }] };
  const [tex, md] = await Promise.all(['latex', 'markdown'].map((format) => callTool({}, 'render', { doc: broken, format })));
  assert.equal(tex.isError, true);
  assert.deepEqual(tex.structuredContent, md.structuredContent);
  assert.match(tex.content[0].text, /does not validate/);
});
