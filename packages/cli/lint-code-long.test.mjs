// SPDX-License-Identifier: Apache-2.0
// lint's code-long: a code or terminal block of more than lint.maxLines lines (default 60), named with its
// count and language; one in an expandable or with meta.full true left alone; off until lint.codeLong, not
// fixable, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const ON = { lint: { codeLong: true } };
const lines = (n) => Array.from({ length: n }, (_, i) => `key${i}: ${i}`).join('\n');
const code = (n, extra = {}) => ({ type: 'code', lang: 'yaml', value: lines(n), ...extra });
const ours = (problems) => problems.filter((p) => p.rule === 'code-long');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's `lint --json` problems for the doc `blocks`, with `config` as its portable-doc.json, in a temp git root. */
async function cli(blocks, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'code-long-'));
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
  assert.ok(r.status < 2, r.stderr);
  return ours(JSON.parse(r.stdout));
}

const mcp = async (blocks, config) => ours((await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}) })).structuredContent.problems);

test('an 80-line code block is named with its count and language; a 40-line one is not; not fixable', async () => {
  const problems = await cli([code(80), code(40)], ON);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.match(problems[0].message, /^the code block \(yaml\) has 80 lines, more than 60, so readers scroll past it .*show a shorter excerpt and link to the full file/);
  assert.equal(LINT_FIXABLE.has('code-long'), false);
  assert.match(ours(lint([{ type: 'code', value: `${lines(61)}\n` }], String, { codeLong: true }))[0].message, /^the code block \(no language\) has 61 lines, more than 60/);
});

test('lint.maxLines 100 silences the 80-line block, and 10 to 2000 is all it takes', async () => {
  assert.deepEqual(await cli([code(80)], { lint: { codeLong: true, maxLines: 100 } }), []);
  for (const maxLines of [9, 2001, 12.5]) {
    const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint: { codeLong: true, maxLines } } }).then(() => null, (err) => err);
    assert.match(e?.message ?? '', /"lint\.maxLines" must be a whole number from 10 to 2000/, String(maxLines));
  }
  const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint: { codeLong: 'yes' } } }).then(() => null, (err) => err);
  assert.match(e?.message ?? '', /"lint\.codeLong" must be true or false/);
});

test('a long block inside an expandable and one with meta.full true are left alone', async () => {
  const blocks = [{ type: 'expandable', summary: 'The whole file', children: [code(80)] }, code(80, { meta: { full: true } }), code(80, { meta: { full: false } })];
  assert.deepEqual((await cli(blocks, ON)).map((p) => p.path), ['/blocks/2']);
});

test('a terminal counts its own lines and its code, named once at the terminal with its code\'s language', async () => {
  const blocks = [{ type: 'terminal', children: [{ type: 'code', lang: 'console', value: lines(50) }, { type: 'code', value: lines(30) }] }, { type: 'terminal', value: lines(70) }, { type: 'terminal', children: [code(20)] }];
  const problems = await cli(blocks, ON);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1']);
  assert.match(problems[0].message, /^the terminal block \(console\) has 80 lines, more than 60/);
  assert.match(problems[1].message, /^the terminal block \(no language\) has 70 lines/);
});

test('off by default and with lint.codeLong false; lint.severity off silences it', async () => {
  const blocks = [code(80), { type: 'terminal', value: lines(80) }];
  assert.deepEqual(await cli(blocks), []);
  assert.deepEqual(await cli(blocks, { lint: { codeLong: false } }), []);
  assert.deepEqual(await cli(blocks, { lint: { codeLong: true, severity: { 'code-long': 'off' } } }), []);
  assert.deepEqual(ours(lint(blocks)), []);
  assert.deepEqual(await mcp(blocks), []);
});

test('MCP lint gives the CLI\'s rows, lint.maxLines too', async () => {
  const blocks = [code(80), code(120), { type: 'expandable', summary: 'All of it', children: [code(200)] }];
  const fromCli = await cli(blocks, ON);
  assert.deepEqual(fromCli.map((p) => p.path), ['/blocks/0', '/blocks/1']);
  assert.deepEqual((await mcp(blocks, ON)).map(row), fromCli.map(row));
  assert.deepEqual((await mcp(blocks, { lint: { codeLong: true, maxLines: 100 } })).map((p) => p.path), ['/blocks/1']);
});
