import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (id, value) => ({ id, type: 'paragraph', content: text(value) });
const before = { title: 'Tides', blocks: [para('p1', 'The quick brown fox.'), para('p2', 'Ports print a tide table.')] };
// One paragraph's word changed and a heading added.
const edited = { title: 'Tides', blocks: [{ id: 'h1', type: 'heading', level: 2, content: text('Setup') }, para('p1', 'The quick red fox.'), para('p2', 'Ports print a tide table.')] };

// The CLI run on files named a and b, the names the tool gives the two sides.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-views-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
async function cli(a, b, flag) {
  fs.writeFileSync(path.join(tmp, 'a'), JSON.stringify(a));
  fs.writeFileSync(path.join(tmp, 'b'), JSON.stringify(b));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const cwd = process.cwd();
  process.chdir(tmp);
  try {
    r.status = await main(['diff', 'a', 'b', ...flag], io);
  } finally {
    process.chdir(cwd);
  }
  assert.equal(r.stderr, '');
  return r;
}
const call = async (tool, args) => (await callTool({}, tool, args)).structuredContent;
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('diff takes view, rows by default, one of the five; apply_ops one of the four', () => {
  for (const name of ['diff', 'apply_ops']) {
    const view = TOOLS.find((t) => t.name === name).inputSchema.properties.view;
    assert.deepEqual(view.enum, ['rows', 'text', 'markdown', 'html', ...(name === 'diff' ? ['outline'] : [])]);
    assert.equal(view.default, 'rows');
  }
});

test('view rows is the reply diff gives without a view', async () => {
  assert.deepEqual(await call('diff', { a: before, b: edited, view: 'rows' }), await call('diff', { a: before, b: edited }));
});

test('view text, markdown and html give exactly what diff --text, --markdown and --html print', async () => {
  const t = await call('diff', { a: before, b: edited, view: 'text' });
  const cliText = await cli(before, edited, ['--text']);
  assert.deepEqual(t, { same: false, text: cliText.stdout });
  assert.match(t.text, /^--- a\n\+\+\+ b\n@@ /);
  assert.match(t.text, /^-The quick brown fox\.$/m);
  assert.match(t.text, /^\+The quick red fox\.$/m);
  assert.match(t.text, /^\+Setup$/m);

  const m = await call('diff', { a: before, b: edited, view: 'markdown' });
  assert.deepEqual(m, { same: false, markdown: (await cli(before, edited, ['--markdown'])).stdout });
  assert.match(m.markdown, /~~brown~~/);
  assert.match(m.markdown, /\*\*red\*\*/);

  const h = await call('diff', { a: before, b: edited, view: 'html' });
  assert.deepEqual(h, { same: false, html: (await cli(before, edited, ['--html'])).stdout });
  assert.match(h.html, /<del>brown<\/del>/);
  assert.match(h.html, /<ins>red<\/ins>/);
});

test('same docs give same: true, empty text and markdown, and a page', async () => {
  assert.deepEqual(await call('diff', { a: before, b: before, view: 'text' }), { same: true, text: '' });
  assert.deepEqual(await call('diff', { a: before, b: before, view: 'markdown' }), { same: true, markdown: '' });
  const h = await call('diff', { a: before, b: before, view: 'html' });
  assert.equal(h.same, true);
  assert.equal(h.html, (await cli(before, before, ['--html'])).stdout);
});

test('ignore_ids works with each view, as diff --ignore-ids does', async () => {
  const renamed = { ...edited, blocks: edited.blocks.map((b, k) => ({ ...b, id: `x${k}` })) };
  for (const view of ['text', 'markdown', 'html']) {
    const out = await call('diff', { a: before, b: renamed, view, ignore_ids: true });
    assert.equal(out[view], (await cli(before, renamed, [`--${view}`, '--ignore-ids'])).stdout, view);
  }
  const ids = edited.blocks.map((b) => ({ ...b, id: `y-${b.id}` }));
  assert.deepEqual(await call('diff', { a: edited, b: { ...edited, blocks: ids }, view: 'markdown', ignore_ids: true }), { same: true, markdown: '' });
});

test('apply_ops with diff: true and view text gives the text of the edit', async () => {
  const ops = [{ op: 'patch-block', id: 'p1', patch: { content: text('The quick red fox.') } }];
  const out = await call('apply_ops', { doc: before, ops, diff: true, view: 'text' });
  assert.equal(out.ok, true);
  assert.equal(out.changes, undefined);
  assert.equal(out.same, false);
  assert.equal(out.text, (await cli(before, out.doc, ['--text'])).stdout);
  assert.match(out.text, /^\+The quick red fox\.$/m);
  const rows = await call('apply_ops', { doc: before, ops, diff: true, view: 'rows' });
  assert.deepEqual(rows, await call('apply_ops', { doc: before, ops, diff: true }));
  await assert.rejects(callTool({}, 'apply_ops', { doc: before, ops, view: 'text' }), invalid(/view goes with diff: true/));
});

test('an unknown view is InvalidParams naming the views', async () => {
  await assert.rejects(callTool({}, 'diff', { a: before, b: edited, view: 'pdf' }), invalid(/view must be one of rows, text, markdown, html, outline, not "pdf"/));
  await assert.rejects(callTool({}, 'apply_ops', { doc: before, ops: [], diff: true, view: 'pdf' }), invalid(/view must be one of rows, text, markdown, html/));
});
