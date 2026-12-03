// SPDX-License-Identifier: Apache-2.0
// MCP check and lint take profile, strict or relaxed: the rules, severities and budget init --profile
// writes, applied as if they were config, with config's own keys and each separate argument winning.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-profile-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => [{ type: 'text', value }];
const sentence =
  'The harbour master walks the long stone pier each morning before dawn to read the tide tables, check the fuel dock, count the moored boats, note the wind and weather, and write a short report for every skipper who plans to sail out that day.';
const doc = {
  title: 'Harbour',
  blocks: [
    { type: 'heading', level: 2, content: text('Tides') },
    { type: 'heading', level: 4, content: text('Spring tides') },
    { type: 'paragraph', content: text(sentence) },
  ],
};

const call = async (tool, args) => (await callTool({}, tool, args)).structuredContent;
const rated = (problems) => Object.fromEntries(problems.map((p) => [p.rule, p.severity]));
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

/** The portable-doc.json `portable-doc init --profile <name>` writes in an empty folder. */
async function initConfig(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main(['init', dir, '--profile', name, '--no-hook', '--no-editor', '--json'], io);
  return JSON.parse(fs.readFileSync(path.join(dir, 'portable-doc.json'), 'utf8'));
}

test('profile strict: the heading jump is an error, the long sentence a warning, and ok is false', async () => {
  const reply = await call('check', { doc, profile: 'strict' });
  assert.equal(reply.ok, false);
  assert.deepEqual(rated(reply.problems), { 'heading-jump': 'error', 'long-sentence': 'warning' });
  assert.equal(reply.counts.budget, 0, 'strict sets a section budget, so the budget check runs');
  assert.equal((await call('check', { doc, profile: 'strict', fail_on: 'error' })).ok, false);
  const lint = await call('lint', { doc, profile: 'strict' });
  assert.deepEqual(rated(lint.problems), { 'heading-jump': 'error', 'long-sentence': 'warning' });
});

test('profile relaxed: both are warnings, and ok follows fail_on', async () => {
  const reply = await call('check', { doc, profile: 'relaxed' });
  assert.deepEqual(rated(reply.problems), { 'heading-jump': 'warning', 'long-sentence': 'warning' });
  assert.equal(reply.ok, false);
  assert.equal(Object.hasOwn(reply.counts, 'budget'), false, 'relaxed sets no budget');
  const lenient = await call('check', { doc, profile: 'relaxed', fail_on: 'error' });
  assert.equal(lenient.ok, true);
  assert.equal(lenient.problems.length, 2, 'the warnings are still listed');
  assert.deepEqual(rated((await call('lint', { doc, profile: 'relaxed' })).problems), { 'heading-jump': 'warning', 'long-sentence': 'warning' });
});

test('config and separate arguments win over the profile', async () => {
  const off = { lint: { severity: { 'heading-jump': 'off' } } };
  const reply = await call('check', { doc, profile: 'strict', config: off });
  assert.deepEqual(rated(reply.problems), { 'long-sentence': 'warning' });
  assert.equal(reply.counts.budget, 0, 'the rest of the profile still applies');
  assert.deepEqual(rated((await call('lint', { doc, profile: 'strict', config: off })).problems), { 'long-sentence': 'warning' });
  assert.deepEqual(rated((await call('check', { doc, profile: 'strict', max_sentence_words: 100 })).problems), { 'heading-jump': 'error' });
  const lint = await call('lint', { doc, profile: 'strict', ignore: ['long-sentence'] });
  assert.deepEqual(rated(lint.problems), { 'heading-jump': 'error' });
});

test('a profile gives what the config init --profile writes gives, read from the same table', async () => {
  for (const name of ['strict', 'relaxed']) {
    const config = await initConfig(name);
    assert.deepEqual(await call('check', { doc, profile: name }), await call('check', { doc, config }), name);
    assert.deepEqual(await call('lint', { doc, profile: name }), await call('lint', { doc, config }), name);
  }
});

test('a profile other than strict or relaxed is InvalidParams naming the two', async () => {
  await assert.rejects(callTool({}, 'check', { doc, profile: 'loose' }), invalid(/unknown profile "loose"; the profiles: relaxed, strict/));
  await assert.rejects(callTool({}, 'lint', { doc, profile: 'loose' }), invalid(/profile.*relaxed.*strict/));
});
