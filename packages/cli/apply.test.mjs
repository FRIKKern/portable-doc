import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => ({ type: 'text', value });
const doc = {
  blocks: [
    { id: 'title', type: 'heading', level: 2, content: [text('Old title')] },
    { id: 'tide', type: 'paragraph', content: [text('The tide turns at noon.')] },
    { id: 'note', type: 'paragraph', content: [text('Gone soon.')] },
  ],
};
const ops = [
  { op: 'set-text', id: 'title', text: 'New title' },
  { op: 'remove-block', id: 'note' },
];

function withFiles(fn, theOps = ops) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-'));
  const file = path.join(dir, 'doc.json');
  const opsFile = path.join(dir, 'ops.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  fs.writeFileSync(opsFile, JSON.stringify(theOps));
  return fn(file, opsFile).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('two ops from a file edit the doc, and --write rewrites it laid out as format lays it out', () =>
  withFiles(async (file, opsFile) => {
    const r = await call(['apply', file, '--ops', opsFile, '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /: applied 2 ops\n$/);
    const written = fs.readFileSync(file, 'utf8');
    assert.equal(written, `${JSON.stringify(JSON.parse(written), null, 2)}\n`);
    const out = JSON.parse(written);
    assert.deepEqual(out.blocks[0], { id: 'title', type: 'heading', level: 2, content: [text('New title')] });
    assert.deepEqual(out.blocks.slice(1), [doc.blocks[1]]);
  }));

test('the ops on stdin, the doc printed', () =>
  withFiles(async (file) => {
    const r = await call(['apply', file], JSON.stringify(ops));
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).blocks.map((b) => b.id), ['title', 'tide']);
  }));

test('an op that is refused exits 1, names its index and reason, and leaves the file untouched', () =>
  withFiles(
    async (file, opsFile) => {
      const before = fs.readFileSync(file, 'utf8');
      const r = await call(['apply', file, '--ops', opsFile, '--write']);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /: op 1: block_not_found notte\nDid you mean note\?\n/);
      assert.match(r.stderr, /not changed, no op applied\n$/);
      assert.equal(r.stdout, '');
      assert.equal(fs.readFileSync(file, 'utf8'), before);
      const json = await call(['apply', file, '--ops', opsFile, '--json']);
      assert.equal(json.status, 1);
      const reply = JSON.parse(json.stdout);
      assert.equal(reply.ok, false);
      assert.equal(reply.op, 1);
      assert.equal(reply.error.code, 'block_not_found');
    },
    [ops[0], { op: 'set-text', id: 'notte', text: 'x' }],
  ));

test('ops whose result does not validate are refused with the errors, and nothing is written', () =>
  withFiles(
    async (file, opsFile) => {
      const before = fs.readFileSync(file, 'utf8');
      const r = await call(['apply', file, '--ops', opsFile, '--write']);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /not changed, the doc would not validate\n$/);
      assert.equal(fs.readFileSync(file, 'utf8'), before);
    },
    [{ op: 'patch-block', id: 'title', patch: { level: 9 } }],
  ));

test('--dry-run prints one line per op and writes nothing; --json gives the doc and the changes', () =>
  withFiles(async (file, opsFile) => {
    const before = fs.readFileSync(file, 'utf8');
    const out = path.join(path.dirname(file), 'out.json');
    const r = await call(['apply', file, '--ops', opsFile, '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'op 0 (set-text title): changed title\nop 1 (remove-block note): removed note\n');
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal(fs.existsSync(out), false);
    const json = await call(['apply', file, '--ops', opsFile, '--json']);
    assert.equal(json.status, 0, json.stderr);
    const reply = JSON.parse(json.stdout);
    assert.equal(reply.ok, true);
    assert.deepEqual(reply.doc.blocks.map((b) => b.id), ['title', 'tide']);
    assert.deepEqual(reply.changes.map((c) => [c.index, c.op, c.changed, c.removed]), [[0, 'set-text', ['title'], []], [1, 'remove-block', [], ['note']]]);
    const written = await call(['apply', file, '--ops', opsFile, '-o', out]);
    assert.equal(written.status, 0, written.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')).blocks.map((b) => b.id), ['title', 'tide']);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }));

test('usage errors exit 2: the doc and the ops both on stdin, ops that are not an array, --dry-run with --write', () =>
  withFiles(async (file) => {
    assert.equal((await call(['apply', '-'], '[]')).status, 2);
    assert.equal((await call(['apply', file], '{"op":"remove-block"}')).status, 2);
    assert.equal((await call(['apply', file, '--dry-run', '--write'], JSON.stringify(ops))).status, 2);
  }));
