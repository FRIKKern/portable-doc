import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const plain = (content) => content.map((n) => n.value).join('');
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

const runbook = {
  title: 'Runbook: Cache restart',
  meta: { owner: 'ops' },
  blocks: [
    { type: 'heading', level: 1, id: 'top', content: text('Runbook: Cache restart') },
    { type: 'toc', id: 'contents', depth: 2 },
    { type: 'paragraph', id: 'about', content: text('Restart the cache when it stops answering.') },
    { type: 'heading', level: 2, id: 'before', content: text('Before you start') },
    { type: 'callout', id: 'warn', tone: 'warning', content: text('Tell the on-call channel first.') },
    { type: 'list', id: 'checks', task: true, items: [{ checked: true, content: text('Page the owner') }, { checked: false, content: text('Open a ticket') }] },
    { type: 'heading', level: 2, id: 'steps', content: text('Steps') },
    { type: 'list', ordered: true, items: [text('Stop it'), text('Start it')] },
    { type: 'section', blocks: [{ type: 'heading', level: 3, content: text('Check it') }, { type: 'code', language: 'sh', code: 'cache ping' }] },
  ],
};

/** What `portable-doc new --like <runbook file> …args` prints. */
async function cli(args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-new-like-'));
  try {
    const from = path.join(dir, 'runbook.json');
    fs.writeFileSync(from, JSON.stringify(runbook));
    let stdout = '';
    let stderr = '';
    const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['new', '--like', from, ...args], io), 0, stderr);
    return JSON.parse(stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('new with like a runbook and title DB failover is the doc portable-doc new --like writes, valid with no lint problems', async () => {
  const reply = await callTool({}, 'new', { like: runbook, title: 'DB failover' });
  assert.equal(reply.isError, undefined);
  const { doc } = reply.structuredContent;
  assert.deepEqual(doc, await cli(['--title', 'DB failover']));
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'toc', 'heading', 'callout', 'list', 'heading', 'heading']);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((h) => [h.level, plain(h.content)]), [[1, 'DB failover'], [2, 'Before you start'], [2, 'Steps'], [3, 'Check it']]);
  assert.deepEqual(doc.blocks[4].items.map((i) => [i.checked, plain(i.content)]), [[false, 'Write this step.'], [false, 'Write this step.']]);
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
});

test('new with like and keep_text keeps paragraphs and the callout and checklist words, as --keep-text', async () => {
  const { doc } = (await callTool({}, 'new', { like: runbook, keep_text: true })).structuredContent;
  assert.deepEqual(doc, await cli(['--keep-text']));
  assert.equal(doc.title, 'Runbook: Cache restart');
  assert.equal(plain(doc.blocks[2].content), 'Restart the cache when it stops answering.');
  assert.equal(plain(doc.blocks[4].content), 'Tell the on-call channel first.');
  assert.deepEqual(validate(doc), { ok: true });
});

test('like with template, keep_text without like, a like with no headings and a like that is not a doc are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'new', { like: runbook, template: 'guide' }), invalid(/like or template/));
  await assert.rejects(callTool({}, 'new', { like: runbook, date: '2026-01-15' }), invalid(/like or template/));
  await assert.rejects(callTool({}, 'new', { keep_text: true }), invalid(/keep_text is for like/));
  await assert.rejects(callTool({}, 'new', { like: runbook, keep_text: 'yes' }), invalid(/keep_text must be true or false/));
  await assert.rejects(callTool({}, 'new', { like: { title: 'Flat', blocks: [{ type: 'paragraph', content: text('No headings.') }] } }), invalid(/no headings/));
  await assert.rejects(callTool({}, 'new', { like: 'runbook.json' }), invalid(/like must be an object with a blocks array/));
});
