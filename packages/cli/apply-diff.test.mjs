// apply --diff: what a list of ops would change, the doc before against the doc after, as diff prints it,
// with the changes and summary MCP apply_ops gives with diff: true; a refused batch prints no diff.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const words = (value) => [{ type: 'text', value }];
const doc = {
  blocks: [
    { type: 'heading', id: 'setup', level: 2, content: words('Setup') },
    { type: 'paragraph', id: 'tide', content: words('The tide turns at noon.') },
    { type: 'paragraph', id: 'note', content: words('Read this first.') },
  ],
};
const ops = [
  { op: 'set-text', id: 'tide', text: 'The tide turns at one.' },
  { op: 'move-block', id: 'note', after: null },
];

function withFiles(opsList, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-diff-'));
  const file = path.join(dir, 'doc.json');
  const opsFile = path.join(dir, 'ops.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  fs.writeFileSync(opsFile, JSON.stringify(opsList));
  return fn(file, opsFile, dir).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('--dry-run --diff prints a changed block with its words marked and a moved block, and writes nothing', () =>
  withFiles(ops, async (file, opsFile, dir) => {
    const r = await call(['apply', file, '--ops', opsFile, '--dry-run', '--diff']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.equal(r.stdout, [`${file} → ${file} + ${opsFile}: 0 added, 0 removed, 1 moved, 1 changed`, '> paragraph note: moved [2] → [0]', '~ paragraph tide: content: The tide turns at [-noon.-]{+one.+}', ''].join('\n'));
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), doc, 'the doc is untouched');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['doc.json', 'ops.json']);
  }));

test('--diff=json gives the changes and summary MCP apply_ops gives with diff: true on the same doc and ops', () =>
  withFiles(ops, async (file, opsFile) => {
    const r = await call(['apply', file, '--ops', opsFile, '--dry-run', '--diff=json']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    const tool = (await callTool({}, 'apply_ops', { doc, ops, diff: true })).structuredContent;
    assert.equal(tool.ok, true);
    assert.deepEqual(out.changes, tool.changes);
    assert.deepEqual(out.summary, tool.summary);
    assert.equal(out.equal, false);
    assert.deepEqual(out.summary, { added: 0, removed: 0, moved: 1, changed: 1, doc: false });
  }));

test('-o with --diff writes the doc, then prints the diff against the written file; --diff=html writes the page', () =>
  withFiles(ops, async (file, opsFile, dir) => {
    const out = path.join(dir, 'out.json');
    const r = await call(['apply', file, '--ops', opsFile, '-o', out, '--diff']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /: 0 added, 0 removed, 1 moved, 1 changed\n/);
    assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).blocks[0].id, 'note');

    const page = path.join(dir, 'page.html');
    const h = await call(['apply', file, '--ops', opsFile, '--dry-run', '--diff=html', '--diff-out', page]);
    assert.equal(h.status, 0, h.stderr);
    assert.match(h.stdout, /^op 0 \(set-text\): changed paragraph tide\n/);
    const html = fs.readFileSync(page, 'utf8');
    assert.match(html, /<del>noon\.<\/del>/);
    assert.match(html, /<ins>one\.<\/ins>/);
  }));

test('a refused op prints the refusal and no diff', () =>
  withFiles([ops[0], { op: 'move-block', id: 'note', after: 'nowhere' }], async (file, opsFile) => {
    const r = await call(['apply', file, '--ops', opsFile, '--dry-run', '--diff']);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /op 1 \(move-block\) refused: block_not_found nowhere/);
    assert.doesNotMatch(r.stderr, /→|\[-|\{\+/);
  }));

test('--diff needs --dry-run, -o or --write, a known view, and --diff-out only with html', () =>
  withFiles(ops, async (file, opsFile) => {
    for (const [extra, message] of [
      [['--diff'], /--diff goes with --dry-run, -o or --write/],
      [['--dry-run', '--diff=yaml'], /--diff is text, json or html/],
      [['--dry-run', '--diff', '--json'], /--diff cannot go with --json/],
      [['--dry-run', '--diff=html'], /--diff=html needs --diff-out/],
      [['--dry-run', '--diff', '--diff-out', 'p.html'], /--diff-out goes with --diff=html/],
      [['--dry-run', '--diff=html', '--diff-out', file], /--diff-out would overwrite/],
    ]) {
      const r = await call(['apply', file, '--ops', opsFile, ...extra]);
      assert.equal(r.status, 2, extra.join(' '));
      assert.match(r.stderr, message);
    }
  }));
