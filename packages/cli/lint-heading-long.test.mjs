// SPDX-License-Identifier: Apache-2.0
// heading-long: a heading of more than lint.maxHeadingWords words (default 12, from 3 to 50), the
// title block left alone, in the CLI and MCP lint alike; portable-doc.json limits and severities apply.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const words = (n) => Array.from({ length: n }, (_, i) => `tide${i}`).join(' ');
const heading = (level, text) => ({ type: 'heading', level, content: [{ type: 'text', value: text }] });
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', value: text }] });
const ours = (problems) => problems.filter((p) => p.rule === 'heading-long').map((p) => p.path);

/** `portable-doc lint doc.json --json` on `blocks` in a temp git root, with `config` as its portable-doc.json: { status, stdout, stderr }. */
async function cli(blocks, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'heading-long-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', '--json'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  return r;
}

const DOC = [para('Tides turn twice a day.'), heading(2, words(13)), heading(2, words(12)), heading(3, words(6))];

test('a 13-word heading gives heading-long with 13 and 12 in its message; a 12-word one does not', async () => {
  const r = await cli(DOC);
  assert.ok(r.status < 2, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(ours(problems), ['/blocks/1']);
  assert.match(problems.find((p) => p.rule === 'heading-long').message, /^the h2 heading has 13 words, more than 12, .*shorten it/);
  assert.deepEqual(ours(lint(DOC)), ['/blocks/1']);
});

test('lint.maxHeadingWords 5 flags a 6-word heading; lint.severity off leaves the rule out', async () => {
  const r = await cli(DOC, { lint: { maxHeadingWords: 5 } });
  assert.deepEqual(ours(JSON.parse(r.stdout)), ['/blocks/1', '/blocks/2', '/blocks/3']);
  assert.match(JSON.parse(r.stdout).find((p) => p.path === '/blocks/3').message, /has 6 words, more than 5/);
  assert.deepEqual(ours(lint(DOC, String, { maxHeadingWords: 5 })), ['/blocks/1', '/blocks/2', '/blocks/3']);
  assert.deepEqual(ours(JSON.parse((await cli(DOC, { lint: { severity: { 'heading-long': 'off' } } })).stdout)), []);
});

test('lint.maxHeadingWords 2 or 60 is a config error naming the range', async () => {
  for (const maxHeadingWords of [2, 60, 7.5]) {
    const r = await cli(DOC, { lint: { maxHeadingWords } });
    assert.equal(r.status, 2, `${maxHeadingWords}: ${r.stdout}`);
    assert.match(r.stderr, /"lint\.maxHeadingWords" must be a whole number from 3 to 50/);
  }
});

test('the title block, an h1 that opens the doc, is left alone; a long h1 further down is not', () => {
  const title = heading(1, words(20));
  assert.deepEqual(ours(lint([title, para('Tides turn twice a day.')])), []);
  assert.deepEqual(ours(lint([para('Tides turn twice a day.'), title])), ['/blocks/1']);
  // An h2 first is no title.
  assert.deepEqual(ours(lint([heading(2, words(13))])), ['/blocks/0']);
});

test('MCP lint reports the same, with config\'s lint.maxHeadingWords and the range refused', async () => {
  const mcp = async (args) => (await callTool({}, 'lint', { doc: { blocks: DOC }, ...args })).structuredContent.problems;
  const problems = await mcp({});
  assert.deepEqual(ours(problems), ['/blocks/1']);
  assert.match(problems.find((p) => p.rule === 'heading-long').message, /has 13 words, more than 12/);
  assert.deepEqual(ours(await mcp({ config: { lint: { maxHeadingWords: 5 } } })), ['/blocks/1', '/blocks/2', '/blocks/3']);
  assert.deepEqual(ours(await mcp({ config: { lint: { maxHeadingWords: 50 } } })), []);
  const error = await mcp({ config: { lint: { maxHeadingWords: 2 } } }).then(() => null, (e) => e);
  assert.ok(error);
  assert.match(error.message, /"lint\.maxHeadingWords" must be a whole number from 3 to 50/);
});
