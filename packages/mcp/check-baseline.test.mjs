// SPDX-License-Identifier: Apache-2.0
// MCP check's baseline: the entries portable-doc check --write-baseline writes, given as a value,
// leave their problems out by the same fingerprint and count them in baselined, as check --baseline
// does. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const para = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });
// Three repeated-word problems, at /blocks/0, /blocks/1 and /blocks/2.
const DOC = { title: 'Harbour', blocks: [para('one', 'Moor the the boat.'), para('two', 'Check the the tide.'), para('three', 'Coil the the rope.')] };

const call = async (args) => (await callTool({}, 'check', args)).structuredContent;

/** The baseline check --write-baseline writes for DOC as docs/a.json, run from a temp repo. */
async function written() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-check-baseline-')));
  const back = process.cwd();
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs/a.json'), JSON.stringify(DOC));
    const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
    process.chdir(dir);
    assert.equal(await main(['check', 'docs', '--write-baseline', 'base.json', '--no-config'], io), 0);
    return JSON.parse(fs.readFileSync(path.join(dir, 'base.json'), 'utf8'));
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('without a baseline the doc gives its three lint problems and no baselined count', async () => {
  const reply = await call({ doc: DOC });
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.problems.map((p) => `${p.check} ${p.rule} ${p.path}`), [0, 1, 2].map((i) => `lint repeated-word /blocks/${i}`));
  assert.equal(Object.hasOwn(reply, 'baselined'), false);
});

test('a baseline of two of the three problems leaves one, ok false and baselined 2', async () => {
  const base = await written();
  assert.equal(base.length, 3);
  const reply = await call({ doc: DOC, baseline: base.slice(0, 2) });
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.problems.map((p) => `${p.check} ${p.rule} ${p.path}`), ['lint repeated-word /blocks/2']);
  assert.equal(reply.counts.lint, 1);
  assert.equal(reply.baselined, 2);
});

test('a baseline of all three gives ok true, no problems and baselined 3', async () => {
  const reply = await call({ doc: DOC, baseline: await written() });
  assert.equal(reply.ok, true);
  assert.deepEqual(reply.problems, []);
  assert.equal(reply.counts.lint, 0);
  assert.equal(reply.baselined, 3);
});

test('entries match by the fingerprint check --write-baseline gives, not by rule and path', async () => {
  const base = (await written()).map((e) => ({ ...e, fingerprint: e.fingerprint.replace(/^./, (c) => (c === '0' ? '1' : '0')) }));
  const reply = await call({ doc: DOC, baseline: base });
  assert.equal(reply.ok, false);
  assert.equal(reply.problems.length, 3);
  assert.equal(reply.baselined, 0);
  // An empty baseline hides nothing.
  assert.equal((await call({ doc: DOC, baseline: [] })).baselined, 0);
});

test('a baseline that is a string, or a list of something else, is InvalidParams with the baseline reader message', async () => {
  for (const baseline of ['base.json', [{ file: 'docs/a.json' }], { entries: [] }]) {
    await assert.rejects(call({ doc: DOC, baseline }), (e) => e.code === ErrorCode.InvalidParams && /baseline: a baseline is a list of \{ file, check, rule, path, fingerprint \}, as check --write-baseline writes it/.test(e.message), JSON.stringify(baseline));
  }
});
