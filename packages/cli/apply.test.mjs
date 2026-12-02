import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = {
  blocks: [
    { type: 'heading', id: 'setup', level: 2, text: 'Setup' },
    { type: 'paragraph', id: 'tide', text: 'The tide turns at noon.' },
    { type: 'paragraph', id: 'old-note', text: 'An old note.' },
  ],
};
const twoOps = [
  { op: 'patch-block', id: 'tide', patch: { text: 'The tide turns at one.' } },
  { op: 'remove-block', id: 'old-note' },
];

function withFiles(ops, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-'));
  const file = path.join(dir, 'doc.json');
  const opsFile = path.join(dir, 'ops.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  fs.writeFileSync(opsFile, JSON.stringify(ops));
  return fn(file, opsFile).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('a two-op file edits the doc: printed without --write, rewritten with it', () =>
  withFiles(twoOps, async (file, opsFile) => {
    const printed = await call(['apply', file, '--ops', opsFile]);
    assert.equal(printed.status, 0, printed.stderr);
    const out = JSON.parse(printed.stdout);
    assert.deepEqual(
      out.blocks.map((b) => b.id),
      ['setup', 'tide'],
    );
    assert.equal(out.blocks[1].text, 'The tide turns at one.');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), doc, 'the file is untouched without --write');

    const written = await call(['apply', file, '--ops', opsFile, '--write']);
    assert.equal(written.status, 0, written.stderr);
    assert.match(written.stdout, /: applied 2 ops\n$/);
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(text, `${JSON.stringify(out, null, 2)}\n`);
  }));

test('the ops can come on stdin, as an array or as { ops }', () =>
  withFiles([], async (file) => {
    for (const input of [JSON.stringify(twoOps), JSON.stringify({ ops: twoOps })]) {
      const r = await call(['apply', file], input);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(JSON.parse(r.stdout).blocks.length, 2);
    }
  }));

test('a bad op exits 1 naming its index and why, and leaves the file untouched', () =>
  withFiles([twoOps[0], { op: 'patch-block', id: 'tidee', patch: {} }], async (file, opsFile) => {
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['apply', file, '--ops', opsFile, '--write']);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /op 1 \(patch-block\) refused: block_not_found tidee\nDid you mean tide\?\n/);
    assert.match(r.stderr, /not changed, the batch was refused\n$/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);

    const json = await call(['apply', file, '--ops', opsFile, '--json']);
    assert.equal(json.status, 1);
    assert.deepEqual(JSON.parse(json.stdout), { ok: false, op: 1, error: { code: 'block_not_found', target: 'tidee', op: 'patch-block', near: 'tide' } });
  }));

test('a result that would not validate exits 1 with its errors and writes nothing', () =>
  withFiles([{ op: 'patch-block', id: 'setup', patch: { level: 9 } }], async (file, opsFile) => {
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['apply', file, '--ops', opsFile, '--write']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /value_not_allowed at \/blocks\/0\/level/);
    assert.match(r.stderr, /not changed, the doc would not validate\n$/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }));

test('--dry-run prints one line per op with what it changed and writes nothing', () =>
  withFiles(twoOps, async (file, opsFile) => {
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['apply', file, '--ops', opsFile, '--dry-run', '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'op 0 (patch-block): changed paragraph tide\nop 1 (remove-block): removed paragraph old-note\n');
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }));

test('--json gives { ok, doc, changes }', () =>
  withFiles(twoOps, async (file, opsFile) => {
    const r = await call(['apply', file, '--ops', opsFile, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.ok, true);
    assert.equal(out.doc.blocks.length, 2);
    assert.deepEqual(
      out.changes.map((c) => [c.kind, c.id]).sort(),
      [
        ['changed', 'tide'],
        ['removed', 'old-note'],
      ],
    );
  }));

test('--json with --write or -o writes the doc, then prints { ok, doc, changes }', () =>
  withFiles(twoOps, async (file, opsFile) => {
    const out = path.join(path.dirname(file), 'out.json');
    const copy = await call(['apply', file, '--ops', opsFile, '--json', '-o', out]);
    assert.equal(copy.status, 0, copy.stderr);
    const printed = JSON.parse(copy.stdout);
    assert.equal(printed.ok, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), printed.doc);

    const r = await call(['apply', file, '--ops', opsFile, '--json', '--write']);
    assert.equal(r.status, 0, r.stderr);
    const json = JSON.parse(r.stdout);
    assert.equal(json.ok, true);
    assert.equal(json.changes.length, 2);
    assert.equal(fs.readFileSync(file, 'utf8'), `${JSON.stringify(json.doc, null, 2)}\n`);
  }));

test('usage errors exit 2: doc and ops both on stdin, ops that are not a list', async () => {
  const both = await call(['apply', '-'], JSON.stringify(doc));
  assert.equal(both.status, 2);
  assert.match(both.stderr, /not both/);
  await withFiles({ op: 'remove-block', id: 'tide' }, async (file, opsFile) => {
    const r = await call(['apply', file, '--ops', opsFile]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /not a list of ops/);
  });
});
