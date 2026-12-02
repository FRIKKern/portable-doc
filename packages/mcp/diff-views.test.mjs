// SPDX-License-Identifier: Apache-2.0
// The diff tool's view text, markdown and html give what portable-doc diff --text, --markdown and --html
// print for the same two docs, saved as files a and b; apply_ops with diff: true takes the same view.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-diff-views-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => [{ type: 'text', value }];
const heading = (id, value) => ({ id, type: 'heading', level: 2, content: text(value) });
const para = (id, value) => ({ id, type: 'paragraph', content: text(value) });
// One paragraph's word changed and a heading added.
const a = { blocks: [heading('setup', 'Setup'), para('p1', 'The quick brown fox jumps.')] };
const b = { blocks: [heading('setup', 'Setup'), para('p1', 'The quick red fox jumps.'), heading('next', 'Next steps')] };

/** What portable-doc diff a b <flags> prints, the two docs saved as files a and b, run from their folder. */
async function cli(left, right, ...flags) {
  fs.writeFileSync(path.join(tmp, 'a'), JSON.stringify(left));
  fs.writeFileSync(path.join(tmp, 'b'), JSON.stringify(right));
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const cwd = process.cwd();
  process.chdir(tmp);
  try {
    await main(['diff', 'a', 'b', ...flags, '--color', 'never'], io);
  } finally {
    process.chdir(cwd);
  }
  return stdout;
}

const view = async (args) => (await callTool({}, 'diff', args)).structuredContent;

test('view text is what diff --text prints', async () => {
  const out = await view({ a, b, view: 'text' });
  assert.deepEqual(out, { same: false, text: await cli(a, b, '--text') });
  assert.match(out.text, /^--- a\n\+\+\+ b\n@@ /);
  assert.match(out.text, /^-The quick brown fox jumps\.$/m);
  assert.match(out.text, /^\+The quick red fox jumps\.$/m);
  assert.match(out.text, /^\+.*Next steps/m);
});

test('view markdown is what diff --markdown prints', async () => {
  const out = await view({ a, b, view: 'markdown' });
  assert.deepEqual(out, { same: false, markdown: await cli(a, b, '--markdown') });
  assert.match(out.markdown, /~~brown~~\*\*red\*\*/);
});

test('view html is the page diff --html writes', async () => {
  const out = await view({ a, b, view: 'html' });
  assert.deepEqual(out, { same: false, html: await cli(a, b, '--html') });
  assert.match(out.html, /<del>brown<\/del><ins>red<\/ins>/);
});

test('ignore_ids goes with each view as --ignore-ids does', async () => {
  const fresh = { blocks: b.blocks.map((blk, k) => ({ ...blk, id: `x-${k}` })) };
  for (const [name, flag] of [['markdown', '--markdown'], ['html', '--html'], ['text', '--text']]) {
    const out = await view({ a, b: fresh, view: name, ignore_ids: true });
    assert.equal(out[name], await cli(a, fresh, flag, '--ignore-ids'), name);
    assert.equal(out.same, false);
  }
});

test('same docs: text and markdown are empty and same is true', async () => {
  assert.deepEqual(await view({ a, b: a, view: 'text' }), { same: true, text: '' });
  assert.deepEqual(await view({ a, b: a, view: 'markdown' }), { same: true, markdown: '' });
  assert.equal((await view({ a, b: a, view: 'html' })).same, true);
});

test('view rows, and no view, give the change rows', async () => {
  const rows = await view({ a, b, view: 'rows' });
  assert.deepEqual(rows, await view({ a, b }));
  assert.deepEqual(rows.summary, { added: 1, removed: 0, moved: 0, changed: 1, doc: false });
});

test('apply_ops with diff: true and view text returns the text of the edit', async () => {
  const ops = [{ op: 'set-text', id: 'p1', text: 'The quick red fox jumps.' }, { op: 'append-block', block: heading('next', 'Next steps') }];
  const out = (await callTool({}, 'apply_ops', { doc: a, ops, diff: true, view: 'text' })).structuredContent;
  assert.equal(out.ok, true);
  assert.equal(out.same, false);
  assert.equal(out.changes, undefined);
  assert.match(out.text, /^--- before\n\+\+\+ after\n@@ /);
  assert.match(out.text, /^\+The quick red fox jumps\.$/m);
  const rows = (await callTool({}, 'apply_ops', { doc: a, ops, diff: true, view: 'rows' })).structuredContent;
  assert.deepEqual(rows, (await callTool({}, 'apply_ops', { doc: a, ops, diff: true })).structuredContent);
});

test('view pdf is InvalidParams naming the four, and view without diff: true is too', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'diff', { a, b, view: 'pdf' }), invalid(/rows, text, markdown, html/));
  await assert.rejects(callTool({}, 'apply_ops', { doc: a, ops: [], diff: true, view: 'pdf' }), invalid(/rows, text, markdown, html/));
  await assert.rejects(callTool({}, 'apply_ops', { doc: a, ops: [], view: 'text' }), invalid(/view goes with diff: true/));
});
