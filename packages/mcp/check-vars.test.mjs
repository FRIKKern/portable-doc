// SPDX-License-Identifier: Apache-2.0
// MCP check takes vars, or uses config's vars when vars is not given: the vars check portable-doc
// check runs, an unknown-var row for each {{name}} they do not define naming the closest, and the
// vars no {{name}} uses listed in unused_vars.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 1, content: text('Install') },
    { type: 'paragraph', content: text('Run {{prodcut}} today.') },
    { type: 'code', language: 'sh', code: 'echo {{nothing}}' },
  ],
};
const call = async (args) => (await callTool({}, 'check', args)).structuredContent;
const varRows = (reply) => reply.problems.filter((p) => p.check === 'vars');

test('check with vars reports {{prodcut}}, naming product, and lists the unused var', async () => {
  const reply = await call({ doc, vars: { product: 'Acme', version: '2.3' } });
  assert.equal(reply.ok, false);
  assert.equal(reply.counts.vars, 1);
  assert.deepEqual(varRows(reply), [
    { check: 'vars', rule: 'unknown-var', path: '/blocks/1/content/0/value', message: '{{prodcut}} is not a var portable-doc.json defines; did you mean {{product}}?', severity: 'error' },
  ]);
  assert.deepEqual(reply.unused_vars, ['product', 'version']);
});

test('check without vars or config vars runs no vars check', async () => {
  const reply = await call({ doc });
  assert.equal(Object.hasOwn(reply.counts, 'vars'), false);
  assert.equal(Object.hasOwn(reply, 'unused_vars'), false);
});

test("config's vars are used when vars is absent, and vars wins when given", async () => {
  const fromConfig = await call({ doc, config: { vars: { product: 'Acme' } } });
  assert.match(varRows(fromConfig)[0].message, /did you mean \{\{product\}\}\?/);
  assert.deepEqual(fromConfig.unused_vars, ['product']);
  const given = await call({ doc, config: { vars: { product: 'Acme' } }, vars: { prodcut: 'Acme' } });
  assert.deepEqual(varRows(given), []);
  assert.equal(given.counts.vars, 0);
  assert.equal(Object.hasOwn(given, 'unused_vars'), false);
  assert.equal(given.ok, true);
});

test('vars does not run with rule or only_checks', async () => {
  assert.equal(Object.hasOwn((await call({ doc, vars: { product: 'Acme' }, only_checks: ['validate'] })).counts, 'vars'), false);
  assert.equal(Object.hasOwn((await call({ doc, vars: { product: 'Acme' }, rule: ['heading-jump'] })).counts, 'vars'), false);
});

test('a bad vars value is InvalidParams naming the entry', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(call({ doc, vars: { product: 3 } }), invalid(/vars "product" must be a string/));
  await assert.rejects(call({ doc, vars: { 'a.b': 'x' } }), invalid(/vars "a\.b": a name holds only letters, digits and dashes/));
  await assert.rejects(call({ doc, config: { vars: { product: 3 } } }), (e) => e.code === ErrorCode.InvalidParams && /vars/.test(e.message));
});
