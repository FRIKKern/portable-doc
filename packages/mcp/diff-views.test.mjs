// SPDX-License-Identifier: Apache-2.0
// The diff tool's text, markdown and html views give what portable-doc diff --text, --markdown and
// --html print for the same two docs, saved as files a and b. The files are throwaways under os.tmpdir().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { MAX_REPLY_BYTES, TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-diff-views-')));
const home = process.cwd();
// The CLI names each side by the path it was given, so the files are a and b in the folder it runs in.
process.chdir(tmp);
after(() => (process.chdir(home), fs.rmSync(tmp, { recursive: true, force: true })));

const text = (value) => [{ type: 'text', value }];
const A = { blocks: [{ id: 'intro', type: 'heading', level: 2, content: text('Tides') }, { id: 'p1', type: 'paragraph', content: text('The harbour floods twice a day.') }] };
const B = { blocks: [...A.blocks.slice(0, 1), { id: 'p1', type: 'paragraph', content: text('The harbour floods twice a night.') }, { id: 'more', type: 'heading', level: 2, content: text('Charts') }] };
fs.writeFileSync('a', JSON.stringify(A));
fs.writeFileSync('b', JSON.stringify(B));

async function cli(...flags) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['diff', 'a', 'b', ...flags], io);
  assert.equal(r.stderr, '');
  return r.stdout;
}
const diff = async (args) => (await callTool({}, 'diff', { a: A, b: B, ...args })).structuredContent;
const invalid = (pattern) => (e) => (assert.equal(e.code, ErrorCode.InvalidParams, e.message), assert.match(e.message, pattern), true);

test('diff takes view: rows, text, markdown or html, rows by default', async () => {
  const view = TOOLS.find((t) => t.name === 'diff').inputSchema.properties.view;
  assert.deepEqual([view.enum, view.default], [['rows', 'text', 'markdown', 'html'], 'rows']);
  assert.deepEqual(TOOLS.find((t) => t.name === 'apply_ops').inputSchema.properties.view.enum, view.enum);
  assert.deepEqual(await diff({ view: 'rows' }), await diff({}));
});

test('view text is what diff --text prints, + and - lines of plain text', async () => {
  const out = await diff({ view: 'text' });
  assert.deepEqual(out, { same: false, text: await cli('--text') });
  assert.match(out.text, /^--- a\n\+\+\+ b\n@@ /);
  assert.match(out.text, /^-The harbour floods twice a day\.$/m);
  assert.match(out.text, /^\+The harbour floods twice a night\.$/m);
  assert.match(out.text, /^\+Charts$/m);
  assert.deepEqual(await diff({ view: 'text', b: A }), { same: true, text: '' });
});

test('view markdown is what diff --markdown prints', async () => {
  const out = await diff({ view: 'markdown' });
  assert.deepEqual(out, { same: false, markdown: await cli('--markdown') });
  assert.match(out.markdown, /~~day~~\*\*night\*\*/);
  assert.deepEqual(await diff({ view: 'markdown', b: A }), { same: true, markdown: '' });
});

test('view html is the page diff --html writes, the changed word marked', async () => {
  const out = await diff({ view: 'html' });
  assert.deepEqual(out, { same: false, html: await cli('--html') });
  assert.match(out.html, /^<!doctype html>/);
  assert.match(out.html, /<del>day<\/del><ins>night<\/ins>/);
  assert.ok(Buffer.byteLength(out.html) < MAX_REPLY_BYTES);
});

test('ignore_ids goes with each view as --ignore-ids does', async () => {
  const fresh = { blocks: B.blocks.map((b, k) => ({ ...b, id: `new-${k}` })) };
  fs.writeFileSync('b', JSON.stringify(fresh));
  try {
    for (const view of ['markdown', 'html']) {
      const out = (await callTool({}, 'diff', { a: A, b: fresh, view, ignore_ids: true })).structuredContent;
      assert.equal(out[view], await cli(`--${view}`, '--ignore-ids'));
    }
    assert.equal((await callTool({}, 'diff', { a: A, b: fresh, view: 'text', ignore_ids: true })).structuredContent.text, await cli('--text'));
  } finally {
    fs.writeFileSync('b', JSON.stringify(B));
  }
});

test('apply_ops with diff: true and view text gives the doc and the text diff of the edit', async () => {
  const ops = [{ op: 'set-text', id: 'p1', text: 'The harbour floods twice a night.' }, { op: 'append-block', block: B.blocks[2] }];
  const reply = await callTool({}, 'apply_ops', { doc: A, ops, diff: true, view: 'text' });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.equal(out.ok, true);
  assert.deepEqual(out.check, { ok: true });
  assert.equal(Object.hasOwn(out, 'changes'), false);
  assert.deepEqual({ same: out.same, text: out.text }, await diff({ view: 'text' }));
});

test('an unknown view is InvalidParams naming the four, and apply_ops takes view only with diff: true', async () => {
  await assert.rejects(diff({ view: 'pdf' }), invalid(/view must be one of rows, text, markdown, html/));
  await assert.rejects(callTool({}, 'apply_ops', { doc: A, ops: [], diff: true, view: 'pdf' }), invalid(/view must be one of rows, text, markdown, html/));
  await assert.rejects(callTool({}, 'apply_ops', { doc: A, ops: [], view: 'text' }), invalid(/view applies only with diff: true/));
});
