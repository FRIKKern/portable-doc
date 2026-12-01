import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('new writes a starter doc with the title given, which validate accepts, and refuses to overwrite it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-'));
  try {
    const file = path.join(dir, 'notes.json');
    const r = await call(['new', file, '--title', 'My notes']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(doc.title, 'My notes');
    assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'callout']);
    const valid = await call(['validate', file]);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);

    const before = fs.readFileSync(file);
    const again = await call(['new', file, '--title', 'Other']);
    assert.equal(again.status, 2);
    assert.ok(again.stderr.includes('notes.json'), again.stderr);
    assert.deepEqual(fs.readFileSync(file), before);

    const forced = await call(['new', file, '--title', 'Other', '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, 'Other');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('new with no file prints the starter doc', async () => {
  const r = await call(['new']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).title, 'Untitled');
});
