// SPDX-License-Identifier: Apache-2.0
// MCP lint and check give each row its severity, from the config they are given, and check's
// fail_on decides ok as portable-doc check --fail-on does.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
const twice = { type: 'paragraph', content: text('Read the the tide tables before you sail.') };
const jumpy = { blocks: [heading(1, 'Tides'), heading(3, 'Spring tides'), twice] };
const fixed = { blocks: [heading(1, 'Tides'), heading(2, 'Spring tides'), twice] };
const config = { lint: { severity: { 'heading-jump': 'error' } } };

const tool = async (name, args) => (await callTool({}, name, args)).structuredContent;
const rated = (rows) => rows.map((p) => [p.rule, p.severity]);

test('with a config making heading-jump an error, MCP lint gives error for the jump and warning for the rest', async () => {
  assert.deepEqual(rated((await tool('lint', { doc: jumpy, config })).problems), [['heading-jump', 'error'], ['repeated-word', 'warning']]);
  const many = await tool('lint', { docs: [{ name: 'a.json', doc: jumpy }], config });
  assert.deepEqual(rated(many.docs[0].problems), [['heading-jump', 'error'], ['repeated-word', 'warning']]);
  // fix lowers the jump and drops the repeated word; what is left keeps its severity.
  const image = { type: 'image', src: '/img/dock.jpg' };
  const fixedUp = await tool('lint', { doc: { blocks: [...jumpy.blocks, image] }, config: { lint: { severity: { 'image-alt': 'error' } } }, fix: true });
  assert.deepEqual(rated(fixedUp.problems), [['image-alt', 'error']]);
});

test('without a config every lint row is warning, and a rule set to off is left out', async () => {
  assert.deepEqual(rated((await tool('lint', { doc: jumpy })).problems), [['heading-jump', 'warning'], ['repeated-word', 'warning']]);
  assert.deepEqual(rated((await tool('lint', { doc: jumpy, config: { lint: { severity: { 'repeated-word': 'off' } } } })).problems), [['heading-jump', 'warning']]);
});

test('MCP check with fail_on error is ok false only because of the jump, and ok true once it is fixed', async () => {
  const strict = await tool('check', { doc: jumpy, config, fail_on: 'error' });
  assert.equal(strict.ok, false);
  assert.deepEqual(strict.problems.map((p) => [p.check, p.rule, p.severity]), [['lint', 'heading-jump', 'error'], ['lint', 'repeated-word', 'warning']]);
  const after = await tool('check', { doc: fixed, config, fail_on: 'error' });
  assert.equal(after.ok, true);
  assert.deepEqual(rated(after.problems), [['repeated-word', 'warning']]);
  // fail_on warning, the default, fails on any row, as check does; without the config the jump is a warning.
  assert.equal((await tool('check', { doc: fixed, config })).ok, false);
  assert.equal((await tool('check', { doc: fixed, config, fail_on: 'warning' })).ok, false);
  assert.equal((await tool('check', { doc: jumpy, fail_on: 'error' })).ok, true);
});

test('validate and links rows are errors, so fail_on error still fails on them', async () => {
  const broken = await tool('check', { doc: { blocks: [{ type: 'nope' }] }, fail_on: 'error' });
  assert.equal(broken.ok, false);
  assert.ok(broken.problems.length > 0 && broken.problems.every((p) => p.check === 'validate' && p.severity === 'error'));
  const link = { type: 'paragraph', content: [{ type: 'link', href: '#nowhere', children: text('See the chart') }] };
  const linked = await tool('check', { doc: { blocks: [...fixed.blocks.slice(0, 2), link] }, fail_on: 'error' });
  assert.equal(linked.ok, false);
  assert.deepEqual(linked.problems.map((p) => [p.check, p.rule, p.severity]), [['links', 'missing', 'error']]);
});

test('fail_on other than error or warning is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'check', { doc: fixed, fail_on: 'never' }), (e) => e.code === ErrorCode.InvalidParams && /fail_on must be "error" or "warning"/.test(e.message));
});
