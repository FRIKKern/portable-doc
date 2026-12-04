// MCP check vars: a vars check as portable-doc check runs it with portable-doc.json's vars, an
// unknown-var row naming the closest var and unused_vars; config's vars are used unless vars is given,
// which wins; a wrong vars is InvalidParams naming the entry. Synthetic docs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const DOC = { title: 'Install', blocks: [
  { id: 'intro', type: 'paragraph', content: [text('Install {{prodcut}} today.')] },
  { id: 'cmd', type: 'code', value: 'npm i {{nothing}}' },
] };
const VARS = { product: 'Acme', version: '2.3' };
const call = async (args) => (await callTool({}, 'check', args)).structuredContent;
const varsRows = (reply) => reply.problems.filter((p) => p.check === 'vars');

test('check with vars reports {{prodcut}} naming product, and lists the vars the doc never uses', async () => {
  const reply = await call({ doc: DOC, vars: VARS });
  assert.deepEqual(varsRows(reply), [{ check: 'vars', rule: 'unknown-var', path: '/blocks/0/content/0/value', message: '{{prodcut}} is not a var portable-doc.json defines; did you mean {{product}}?', severity: 'error' }]);
  assert.equal(reply.counts.vars, 1);
  assert.deepEqual(reply.unused_vars, ['product', 'version']);
  assert.equal(reply.ok, false);
});

test('without vars there is no vars check', async () => {
  const reply = await call({ doc: DOC });
  assert.equal(Object.hasOwn(reply.counts, 'vars'), false);
  assert.equal(Object.hasOwn(reply, 'unused_vars'), false);
});

test("config's vars are used when vars is absent, and vars wins when given", async () => {
  const fromConfig = await call({ doc: DOC, config: { vars: { prodcut: 'Acme' } } });
  assert.deepEqual(varsRows(fromConfig), []);
  assert.deepEqual(fromConfig.unused_vars, []);
  const given = await call({ doc: DOC, config: { vars: { prodcut: 'Acme' } }, vars: VARS });
  assert.deepEqual(varsRows(given).map((p) => p.rule), ['unknown-var']);
  assert.deepEqual(given.unused_vars, ['product', 'version']);
});

test('vars does not run with only_checks or rule', async () => {
  assert.equal(Object.hasOwn((await call({ doc: DOC, vars: VARS, only_checks: ['lint'] })).counts, 'vars'), false);
  assert.equal(Object.hasOwn((await call({ doc: DOC, vars: VARS, rule: ['heading-jump'] })).counts, 'vars'), false);
});

test("MCP check's vars rows are portable-doc check --json's for the same vars", async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-check-vars-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ vars: VARS }));
  fs.writeFileSync(path.join(dir, 'install.json'), JSON.stringify(DOC));
  const cli = spawnSync(process.execPath, [BIN, 'check', 'install.json', '--json'], { cwd: dir, encoding: 'utf8' });
  const rows = JSON.parse(cli.stdout);
  const shape = ({ check, rule, path: at, message }) => ({ check, rule, path: at, message });
  const reply = await call({ doc: DOC, vars: VARS });
  assert.deepEqual(varsRows(reply).map(shape), rows.filter((p) => p.check === 'vars').map(shape));
});

test('a bad vars is InvalidParams naming the entry', async () => {
  await assert.rejects(callTool({}, 'check', { doc: DOC, vars: { product: ['Acme'] } }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, /vars "product" must be a string/);
    return true;
  });
});
