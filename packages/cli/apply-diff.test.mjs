// SPDX-License-Identifier: Apache-2.0
// apply --diff prints what a list of ops would change, as diff prints it, and --diff=json gives
// the changes and summary MCP apply_ops gives with diff: true.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = {
  blocks: [
    { type: 'heading', id: 'setup', level: 2, text: 'Setup' },
    { type: 'paragraph', id: 'tide', content: [{ type: 'text', value: 'The tide turns at noon.' }] },
    { type: 'paragraph', id: 'old-note', text: 'An old note.' },
  ],
};
const ops = [
  { op: 'set-text', id: 'tide', text: 'The tide turns at one.' },
  { op: 'move-block', id: 'old-note', after: null },
];

function withFiles(list, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-diff-'));
  const file = path.join(dir, 'doc.json');
  const opsFile = path.join(dir, 'ops.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  fs.writeFileSync(opsFile, JSON.stringify(list));
  return fn(file, opsFile, dir).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('apply --dry-run --diff prints the changed block with its changed words and the moved block, writing nothing', () =>
  withFiles(ops, async (file, opsFile, dir) => {
    const r = await call(['apply', file, '--ops', opsFile, '--dry-run', '--diff']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const lines = r.stdout.trimEnd().split('\n');
    assert.equal(lines[0], `${file} → ${file} after ${opsFile}: 0 added, 0 removed, 1 moved, 1 changed`);
    assert.ok(lines.includes('~ paragraph tide: content: The tide turns at [-noon.-]{+one.+}'), r.stdout);
    assert.ok(lines.includes('> paragraph old-note: moved [2] → [0]'), r.stdout);
    assert.equal(lines.length, 3, r.stdout);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), doc, 'the doc is untouched');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['doc.json', 'ops.json']);
  }));

test('apply --diff=json gives the changes and summary MCP apply_ops gives with diff: true', () =>
  withFiles(ops, async (file, opsFile) => {
    const r = await call(['apply', file, '--ops', opsFile, '--dry-run', '--diff=json']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    const tool = (await callTool({}, 'apply_ops', { doc, ops, diff: true })).structuredContent;
    assert.deepEqual({ changes: out.changes, summary: out.summary }, { changes: tool.changes, summary: tool.summary });
    assert.deepEqual(out.summary, { added: 0, removed: 0, moved: 1, changed: 1, doc: false });
    assert.equal(out.equal, false);
  }));

test('a refused op prints the refusal and no diff', () =>
  withFiles([ops[0], { op: 'set-text', id: 'no-such', text: 'x' }], async (file, opsFile) => {
    for (const flag of ['--diff', '--diff=json']) {
      const r = await call(['apply', file, '--ops', opsFile, '--dry-run', flag]);
      assert.equal(r.status, 1);
      assert.equal(r.stdout, '');
      assert.match(r.stderr, /op 1 \(set-text\) refused: block_not_found no-such/);
    }
  }));

test('--write --diff writes the doc, then prints the changes', () =>
  withFiles(ops, async (file, opsFile) => {
    const r = await call(['apply', file, '--ops', opsFile, '--write', '--diff']);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trimEnd().split('\n');
    assert.equal(lines[0], `${file}: applied 2 ops`);
    assert.match(lines[1], / 1 moved, 1 changed$/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).blocks.map((b) => b.id), ['old-note', 'setup', 'tide']);
  }));

test('--diff=html writes diff --html\'s page to --diff-out, changed words marked', () =>
  withFiles(ops, async (file, opsFile, dir) => {
    const page = path.join(dir, 'changes.html');
    const r = await call(['apply', file, '--ops', opsFile, '--dry-run', '--diff=html', '--diff-out', page]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    const html = fs.readFileSync(page, 'utf8');
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<del>noon\.<\/del>/);
    assert.match(html, /<ins>one\.<\/ins>/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), doc);
  }));

test('--diff usage errors exit 2', () =>
  withFiles(ops, async (file, opsFile, dir) => {
    const cases = [
      [['--diff'], /--diff goes with --dry-run, -o or --write/],
      [['--dry-run', '--diff=xml'], /--diff takes =json, =html or no value/],
      [['--dry-run', '--diff', '--json'], /--diff cannot go with --json/],
      [['--dry-run', '--diff=html'], /--diff=html needs --diff-out/],
      [['--dry-run', '--diff', '--diff-out', path.join(dir, 'x.html')], /--diff-out goes with --diff=html/],
      [['--dry-run', '--diff=html', '--diff-out', file], /--diff-out would overwrite/],
    ];
    for (const [extra, message] of cases) {
      const r = await call(['apply', file, '--ops', opsFile, ...extra]);
      assert.equal(r.status, 2, extra.join(' '));
      assert.match(r.stderr, message);
    }
  }));
