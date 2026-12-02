// render's format latex: the same article portable-doc render --format latex prints, the body
// alone, one section, omit_types, and the refusals the other formats give.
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

// Synthetic: a short paper with an Install section holding a code block in a section block.
const para = (id, text) => ({ id, type: 'paragraph', text });
const INSTALL = [
  { id: 'install', type: 'heading', level: 2, text: 'Install' },
  para('p2', 'Fetch the charts & tables.'),
  { id: 'box', type: 'section', blocks: [para('p-box', 'Run this first.'), { id: 'run', type: 'code', value: 'make tide' }] },
];
const DOC = {
  title: 'Harbour paper',
  blocks: [
    { id: 'intro', type: 'heading', level: 2, text: 'Intro' },
    para('p1', 'Tides turn 50% of the time.'),
    { id: 'eq', type: 'equation', display: true, tex: 'a^2 + b^2 = c^2' },
    ...INSTALL,
    { id: 'faq', type: 'heading', level: 2, text: 'Questions' },
    para('p3', 'Ask the harbour master.'),
  ],
};

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const latex = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'latex', ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent.latex;
};

test('render lists latex among its formats and takes body', () => {
  const { format, body } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(format.enum.includes('latex'));
  assert.equal(body.type, 'boolean');
});

test('format latex gives { latex }, what portable-doc render --format latex prints for the same doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-latex-'));
  try {
    const file = path.join(dir, 'paper.json');
    fs.writeFileSync(file, JSON.stringify(DOC));
    const cli = spawnSync(process.execPath, [bin, 'render', file, '--format', 'latex'], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    const got = await latex({});
    assert.equal(got, cli.stdout);
    assert.ok(got.startsWith('\\documentclass{article}\n'), got);
    assert.ok(got.includes('\\title{Harbour paper}'));
    assert.ok(got.includes('50\\% of'));
    // section too: the CLI's --section and render's section cut the same part.
    const part = spawnSync(process.execPath, [bin, 'render', file, '--format', 'latex', '--section', 'install'], { encoding: 'utf8' });
    assert.equal(part.status, 0, part.stderr);
    assert.equal(await latex({ section: '#install' }), part.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('body: true gives only the blocks, no documentclass, preamble or \\begin{document}', async () => {
  const got = await latex({ body: true });
  assert.equal(got, toLatex(DOC, { body: true }));
  assert.doesNotMatch(got, /\\documentclass|\\usepackage|\\begin\{document\}|\\end\{document\}|\\title/);
  assert.ok(got.includes('Tides turn 50\\% of the time.'));
  assert.equal(await latex({ body: false }), toLatex(DOC));
});

test('section #install gives only that heading and the blocks under it', async () => {
  const got = await latex({ section: '#install', body: true });
  assert.equal(got, toLatex({ ...DOC, blocks: INSTALL }, { body: true }));
  assert.ok(got.includes('Install') && got.includes('make tide'), got);
  assert.doesNotMatch(got, /Intro|Tides|Questions|harbour master/);
});

test('omit_types leaves blocks of those types out at any depth', async () => {
  const got = await latex({ omit_types: ['code', 'equation'] });
  assert.equal(got, toLatex(DOC, { omitTypes: ['code', 'equation'] }));
  assert.doesNotMatch(got, /make tide|a\^2/);
  assert.ok(got.includes('Run this first.'));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', omit_types: ['cod'] }), invalid(/omit_types holds "cod", not a block type/));
});

test('a doc that does not validate is the same tool error the other formats give', async () => {
  const broken = { blocks: [{ type: 'heading', level: 9, text: 'Too deep' }] };
  const asLatex = await callTool({}, 'render', { doc: broken, format: 'latex' });
  const asText = await callTool({}, 'render', { doc: broken, format: 'text' });
  assert.equal(asLatex.isError, true);
  assert.deepEqual(asLatex.structuredContent, asText.structuredContent);
  assert.match(asLatex.structuredContent.error, /^the doc does not validate/);
});

test('body with another format, a body that is not a boolean, and options latex does not take are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', body: true }), invalid(/^body applies only to format latex, not markdown$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, body: true }), invalid(/^body applies only to format latex, not html$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', body: 'yes' }), invalid(/^body must be true or false$/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', links: 'notes' }), invalid(/links applies only to format markdown or text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', width: 72 }), invalid(/width applies only to format text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', standalone: true }), invalid(/standalone applies only to format html, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', mode: 'round-trip' }), invalid(/mode applies only to format markdown, not latex/));
});
