// render's latex and confluence formats: what portable-doc render --format latex and confluence
// print, body: true for LaTeX without its preamble, section and omit_types as the text formats take them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { toLatex } from '@portable-doc/text';
import { TOOLS, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));

// Synthetic: three sections; Install holds a code block nested in a callout's body.
const para = (id, text) => ({ id, type: 'paragraph', text });
const h2 = (id, text) => ({ id, type: 'heading', level: 2, text });
const NESTED = { id: 'box', type: 'callout', tone: 'info', title: 'First', content: [{ type: 'text', value: 'Before you start.' }], slots: { body: [para('p-box', 'Run this first.'), { id: 'run', type: 'code', value: 'make tide' }] } };
const DOC = {
  title: 'Harbour guide',
  blocks: [h2('intro', 'Intro'), para('p1', 'Tides turn twice a day & 50% of boats wait.'), { type: 'heading', level: 2, text: 'Install' }, para('p2', 'Fetch the charts.'), NESTED, h2('faq', 'Questions'), para('p3', 'Ask the harbour master.')],
};

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const ok = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
/** What portable-doc render prints for DOC, read from stdin, with these flags. */
const cli = (...flags) => {
  const r = spawnSync(process.execPath, [BIN, 'render', ...flags], { input: JSON.stringify(DOC), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test('render lists latex and confluence among its formats, and takes body', () => {
  const { format, body } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(format.enum.includes('latex'));
  assert.ok(format.enum.includes('confluence'));
  assert.equal(body.type, 'boolean');
});

test('format latex gives { latex }, the article portable-doc render --format latex prints', async () => {
  const { latex } = await ok({ format: 'latex' });
  assert.equal(latex, cli('--format', 'latex'));
  assert.ok(latex.startsWith('\\documentclass{article}\n'), latex);
  assert.match(latex, /\\title\{Harbour guide\}/);
  assert.match(latex, /50\\% of boats/);
});

test('format latex with body: true gives the body alone, with no documentclass', async () => {
  const { latex } = await ok({ format: 'latex', body: true });
  assert.equal(latex, toLatex(DOC, { body: true }));
  assert.doesNotMatch(latex, /\\documentclass|\\begin\{document\}/);
  assert.match(latex, /Fetch the charts\./);
  assert.equal((await ok({ format: 'latex', body: false })).latex, cli('--format', 'latex'));
});

test('format confluence gives { confluence }, the storage format portable-doc render --format confluence prints', async () => {
  const { confluence } = await ok({ format: 'confluence' });
  assert.equal(confluence, cli('--format', 'confluence'));
  assert.match(confluence, /<h2>Install<\/h2>/);
  assert.match(confluence, /make tide/);
});

test('section #install cuts both formats as render --section install does', async () => {
  for (const format of ['latex', 'confluence']) {
    const got = (await ok({ format, section: '#install' }))[format];
    assert.equal(got, cli('--format', format, '--section', 'install'), format);
    assert.match(got, /Fetch the charts/, format);
    assert.doesNotMatch(got, /Tides turn|harbour master/, format);
  }
});

test('omit_types leaves those blocks out of both formats at any depth, the rest kept', async () => {
  for (const format of ['latex', 'confluence']) {
    const got = (await ok({ format, omit_types: ['code'] }))[format];
    assert.doesNotMatch(got, /make tide/, format);
    assert.match(got, /Run this first\./, format);
  }
  assert.equal(DOC.blocks[4].slots.body.length, 2, 'the doc sent is left as it was');
});

test('options for another format are InvalidParams naming it; body is for latex only', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'confluence', body: true }), invalid(/body applies only to format latex, not confluence/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', body: true }), invalid(/body applies only to format latex, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', links: 'reference' }), invalid(/links applies only to format markdown or text, not latex/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'confluence', width: 72 }), invalid(/width applies only to format text, not confluence/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'latex', omit_types: ['codez'] }), invalid(/not a block type/));
});

test('a broken doc with format latex or confluence is a tool error with the errors', async () => {
  for (const format of ['latex', 'confluence']) {
    const reply = await callTool({}, 'render', { doc: { blocks: [{ type: 'heading', level: 9, text: 'x' }] }, format });
    assert.equal(reply.isError, true, format);
    assert.deepEqual(reply.structuredContent.errors.map((e) => e.code), ['value_not_allowed']);
  }
});
