// SPDX-License-Identifier: Apache-2.0
// MCP lint and check take config, a portable-doc.json as an object, and apply it as the CLI
// applies the file: the same problems as portable-doc lint and check run beside that file, the
// CLI reader's own errors as InvalidParams, and a separate argument given beside it winning.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

// n words in sentences of ten, so long-paragraph flags them and long-sentence does not.
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}${i % 10 === 9 ? '.' : ''}`).join(' ');
const text = (value) => [{ type: 'text', value }];
const doc = {
  blocks: [
    { type: 'heading', level: 2, content: text('Tides') },
    { type: 'heading', level: 4, content: text('Spring tides') },
    { type: 'paragraph', content: text('Send an e-mail to the harbour office.') },
    { type: 'paragraph', content: text(words(160)) },
  ],
};
const lintConfig = { lint: { ignore: ['long-paragraph'], terms: { 'e-mail': 'email' } } };

/** The CLI's reply to `args` run in a temp git root holding doc.json and `config` as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-config-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main([...args, 'doc.json', '--json'], io);
  } finally {
    process.chdir(back);
  }
  return { ...r, json: JSON.parse(r.stdout) };
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('lint with config gives the problems portable-doc lint gives beside that portable-doc.json', async () => {
  const { problems } = (await callTool({}, 'lint', { doc, config: lintConfig })).structuredContent;
  const run = await cli(lintConfig, ['lint']);
  assert.equal(run.status, 1, run.stderr);
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), run.json);
  assert.deepEqual(problems.map((p) => p.rule), ['heading-jump', 'terms']);
});

test('lint with config fix fixes the terms config gives, as the lint tool does with terms', async () => {
  const reply = (await callTool({}, 'lint', { doc, config: lintConfig, fix: true })).structuredContent;
  assert.deepEqual(reply, (await callTool({}, 'lint', { doc, ignore: ['long-paragraph'], terms: { 'e-mail': 'email' }, fix: true })).structuredContent);
  assert.ok(reply.fixed.some((f) => f.rule === 'terms' && f.after === 'email'));
});

test('a separate argument beside config wins: ignore or only replaces its lists, max_words its maxWords', async () => {
  const rules = async (args) => (await callTool({}, 'lint', { doc, config: lintConfig, ...args })).structuredContent.problems.map((p) => p.rule);
  assert.deepEqual(await rules({ ignore: [] }), ['heading-jump', 'long-paragraph', 'terms']);
  assert.deepEqual(await rules({ only: ['long-paragraph'] }), ['long-paragraph']);
  assert.deepEqual(await rules({ terms: { 'snail-mail': 'post' } }), ['heading-jump']);
  const config = { lint: { maxWords: 20 } };
  assert.deepEqual((await callTool({}, 'lint', { doc, config })).structuredContent.problems.map((p) => p.rule), ['heading-jump', 'long-paragraph']);
  assert.deepEqual((await callTool({}, 'lint', { doc, config, max_words: 200 })).structuredContent.problems.map((p) => p.rule), ['heading-jump']);
});

test('check with config applies its lint and budget, failing as portable-doc check does beside that file', async () => {
  const config = { ...lintConfig, budget: { docWords: 20, paths: { 'reference/': { docWords: 10000 } } } };
  const reply = (await callTool({}, 'check', { doc, config })).structuredContent;
  const run = await cli(config, ['check']);
  assert.equal(run.status, 1, run.stderr);
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.problems.map(({ severity, uri, ...p }) => p), run.json.map(({ file, ...p }) => p));
  assert.equal(reply.counts.budget, 1);
  assert.equal(reply.problems.find((p) => p.check === 'budget').rule, 'doc-words');
  // budget beside config wins over its budget; skip budget leaves config's budget out with no error.
  assert.equal((await callTool({}, 'check', { doc, config, budget: { docWords: 10000 } })).structuredContent.counts.budget, 0);
  const skipped = (await callTool({}, 'check', { doc, config, skip: ['budget', 'lint'] })).structuredContent;
  assert.deepEqual(skipped.counts, { validate: 0, links: 0 });
});

test('a wrong config is InvalidParams with the CLI reader\'s message, in lint and in check', async () => {
  for (const name of ['lint', 'check']) {
    await assert.rejects(callTool({}, name, { doc, config: { lnt: {} } }), invalid(/config: unknown key "lnt"; the keys: lint, exclude, format, budget, lsp, baseline, templates, index, references, journal, extends, kinds, redact, versions, vars, root, editUrl, translations, issueUrl, approvals, preflight, site$/));
    await assert.rejects(callTool({}, name, { doc, config: { lint: { ignore: ['long-paragraf'] } } }), invalid(/unknown rule "long-paragraf" in lint\.ignore/));
    await assert.rejects(callTool({}, name, { doc, config: { lint: { maxWords: 5 } } }), invalid(/"lint\.maxWords" must be a whole number from 20/));
    await assert.rejects(callTool({}, name, { doc, config: { lint: { ignore: [], only: [] } } }), invalid(/give lint\.ignore or lint\.only, not both/));
    await assert.rejects(callTool({}, name, { doc, config: { lint: { terms: 'terms.json' } } }), invalid(/"lint\.terms" must be an object of words/));
    await assert.rejects(callTool({}, name, { doc, config: { budget: { docWords: 0 } } }), invalid(/budget\.docWords" must be a whole number from 1/));
    await assert.rejects(callTool({}, name, { doc, config: [] }), invalid(/config: must be an object/));
  }
});

test('config\'s exclude and format are read and left alone, as one doc has no folder or file to format', async () => {
  const reply = (await callTool({}, 'lint', { doc, config: { ...lintConfig, exclude: ['drafts/**'], format: { canonical: true } } })).structuredContent;
  assert.deepEqual(reply, (await callTool({}, 'lint', { doc, config: lintConfig })).structuredContent);
});
