// SPDX-License-Identifier: Apache-2.0
// MCP new with like gives the doc portable-doc new --like writes for the same source and title.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const runbook = {
  title: 'Runbook: Cache restart',
  meta: { owner: 'ops' },
  blocks: [
    { type: 'heading', level: 1, id: 'top', content: text('Runbook: Cache restart') },
    { type: 'toc', id: 'contents', depth: 2, items: [{ text: 'Old entry' }] },
    { type: 'paragraph', id: 'about', content: text('Restart the cache when it stops answering.') },
    { type: 'heading', level: 2, id: 'before', content: text('Before you start') },
    { type: 'callout', id: 'warn', tone: 'warning', content: text('Tell the on-call channel first.') },
    { type: 'list', id: 'checks', task: true, items: [{ checked: true, content: text('Page the owner') }, { checked: false, content: text('Open a ticket') }] },
    { type: 'heading', level: 2, id: 'steps', content: text('Steps') },
    { type: 'list', ordered: true, items: [text('Stop it'), text('Start it')] },
    { type: 'section', blocks: [{ type: 'heading', level: 3, content: text('Check it') }, { type: 'code', language: 'sh', code: 'cache ping' }] },
  ],
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-new-like-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const FILE = path.join(dir, 'runbook.json');
fs.writeFileSync(FILE, JSON.stringify(runbook));

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(args, io), 0);
  return JSON.parse(stdout);
}

const made = async (args) => (await callTool({}, 'new', args)).structuredContent.doc;
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const lintClean = async (doc) => assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);

test('new with like a runbook and title DB failover is what portable-doc new --like writes, valid and lint-clean', async () => {
  const doc = await made({ like: runbook, title: 'DB failover' });
  assert.deepEqual(doc, await cli(['new', '--like', FILE, '--title', 'DB failover']));
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'toc', 'heading', 'callout', 'list', 'heading', 'heading']);
  assert.equal(doc.blocks[0].id, 'db-failover');
  assert.equal(validate(doc).ok, true);
  await lintClean(doc);
});

test('without title the like doc keeps its title, as new --like does', async () => {
  assert.deepEqual(await made({ like: runbook }), await cli(['new', '--like', FILE]));
});

test('keep_text keeps paragraphs, and callout and checklist words, as --keep-text', async () => {
  const doc = await made({ like: runbook, title: 'DB failover', keep_text: true });
  assert.deepEqual(doc, await cli(['new', '--like', FILE, '--title', 'DB failover', '--keep-text']));
  assert.ok(doc.blocks.some((b) => b.type === 'paragraph' && b.content[0].value === 'Restart the cache when it stops answering.'));
  assert.equal(validate(doc).ok, true);
  await lintClean(doc);
});

test('like with template, a like doc with no headings, a like that is not a doc and a keep_text that is not a boolean are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'new', { like: runbook, template: 'guide' }), invalid(/like or template, not both/));
  await assert.rejects(callTool({}, 'new', { like: { blocks: [{ type: 'paragraph', content: text('No heading.') }] } }), invalid(/like has no headings/));
  await assert.rejects(callTool({}, 'new', { like: 'runbook.json' }), invalid(/^.*like must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'new', { like: runbook, keep_text: 'yes' }), invalid(/keep_text must be true or false/));
});
