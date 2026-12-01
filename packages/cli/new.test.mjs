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

test('new writes a starter doc with the --title given, and validate accepts it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-'));
  try {
    const file = path.join(dir, 'notes.json');
    const r = await call(['new', file, '--title', 'Trip notes']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(doc.title, 'Trip notes');
    assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'callout']);
    assert.deepEqual(doc.blocks[0].content, [{ type: 'text', value: 'Trip notes' }]);
    const valid = await call(['validate', file]);
    assert.equal(valid.status, 0, valid.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('new onto a file that is there exits 2, names it and leaves it unchanged; --force replaces it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-'));
  try {
    const file = path.join(dir, 'notes.json');
    assert.equal((await call(['new', file, '--title', 'First'])).status, 0);
    const before = fs.readFileSync(file, 'utf8');
    const again = await call(['new', file, '--title', 'Second']);
    assert.equal(again.status, 2);
    assert.ok(again.stderr.includes('notes.json'), again.stderr);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const forced = await call(['new', file, '--title', 'Second', '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, 'Second');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('new with no file prints the starter doc to stdout, titled Untitled, and it validates', async () => {
  const r = await call(['new']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).title, 'Untitled');
  assert.equal((await call(['validate'], r.stdout)).status, 0);
});
