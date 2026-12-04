// SPDX-License-Identifier: Apache-2.0
// heading-long: a heading of more words than lint.headingMaxWords (12 by default, 3 to 50), counted as
// long-paragraph counts words. The doc's title is no block, so never counted. lint.severity silences it,
// it is not fixable, and MCP lint (with config) gives what the CLI gives, plus severity and uri.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE, LINT_OPTIONS, LINT_RULES } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const words = (n) => Array.from({ length: n }, (_, i) => ['tide', 'boat', 'harbour', 'net', 'quay', 'ferry'][i % 6]).join(' ');
const TITLE = words(20);
const doc = () => ({ title: TITLE, blocks: [heading(1, words(13)), heading(2, words(12)), heading(2, words(6)), { type: 'paragraph', content: [{ type: 'text', value: words(30) }] }] });
const ours = (problems) => problems.filter((p) => p.rule === 'heading-long');

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heading-long-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true });
  }
  return r;
}

test('a 13-word heading gives heading-long naming 13 and 12; a 12-word one, the paragraph and the 20-word title do not', async () => {
  const r = await cli(null, ['lint', 'doc.json', '--json', '--only', 'heading-long']);
  assert.equal(r.status, 1, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [['heading-long', '/blocks/0']]);
  assert.match(problems[0].message, /^the h1 heading has 13 words, more than 12, /);
  assert.deepEqual(ours(lint(doc().blocks)), problems);
  assert.deepEqual(ours(lint([heading(2, words(12))])), []);
});

test('lint.headingMaxWords 5 flags the 6-word heading too; lint.severity off leaves the rule out', async () => {
  const r = await cli({ lint: { headingMaxWords: 5 } }, ['lint', 'doc.json', '--json', '--only', 'heading-long']);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/2']);
  assert.match(problems[2].message, /has 6 words, more than 5,/);
  assert.equal(ours(lint([heading(2, words(6))], String, { headingMaxWords: 5 })).length, 1);
  const off = await cli({ lint: { severity: { 'heading-long': 'off' } } }, ['lint', 'doc.json', '--json']);
  assert.deepEqual(ours(JSON.parse(off.stdout)), []);
});

test('lint.headingMaxWords 2, 60 or 7.5 is a config error naming the range', async () => {
  for (const bad of [2, 60, 7.5]) {
    const r = await cli({ lint: { headingMaxWords: bad } }, ['lint', 'doc.json']);
    assert.equal(r.status, 2, String(bad));
    assert.match(r.stderr, /"lint\.headingMaxWords" must be a whole number from 3 to 50/, String(bad));
  }
  for (const edge of [3, 50]) assert.equal((await cli({ lint: { headingMaxWords: edge } }, ['lint', 'doc.json', '--json', '--only', 'heading-long'])).status, edge === 3 ? 1 : 0);
});

test('the rule table names the option, no --fix, and linked-heading-id as the way to keep links working', () => {
  assert.deepEqual(LINT_OPTIONS['heading-long'].map((o) => [o.key, o.default]), [['headingMaxWords', '12']]);
  assert.equal(LINT_FIXABLE.has('heading-long'), false);
  assert.match(LINT_RULES['heading-long'][1], /linked-heading-id/);
});

test('MCP lint gives what the CLI gives, with config lint.headingMaxWords, and refuses one out of range', async () => {
  const plain = (await callTool({}, 'lint', { doc: doc() })).structuredContent;
  assert.deepEqual(ours(plain.problems).map(({ severity, uri, ...p }) => p), JSON.parse((await cli(null, ['lint', 'doc.json', '--json', '--only', 'heading-long'])).stdout));
  const config = { lint: { headingMaxWords: 5 } };
  const set = (await callTool({}, 'lint', { doc: doc(), config })).structuredContent;
  assert.deepEqual(ours(set.problems).map(({ severity, uri, ...p }) => p), JSON.parse((await cli(config, ['lint', 'doc.json', '--json', '--only', 'heading-long'])).stdout));
  await assert.rejects(callTool({}, 'lint', { doc: doc(), config: { lint: { headingMaxWords: 60 } } }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, /from 3 to 50/);
    return true;
  });
});
