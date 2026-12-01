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

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('new writes a starter doc with the --title given, and validate accepts it', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'hello.json');
    const r = await call(['new', file, '--title', 'Hello there']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${file}\n`);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(doc.title, 'Hello there');
    assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'callout']);
    const v = await call(['validate', file]);
    assert.equal(v.status, 0, `${v.stdout}${v.stderr}`);
  }));

test('new onto a file already there exits 2, names it and leaves it unchanged, unless --force', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'hello.json');
    assert.equal((await call(['new', file, '--title', 'First'])).status, 0);
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['new', file, '--title', 'Second']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /already there/);
    assert.ok(r.stderr.includes(file), r.stderr);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal((await call(['new', file, '--title', 'Second', '--force'])).status, 0);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, 'Second');
  }));

test('new with no file prints the starter doc to stdout, and validate accepts it', async () => {
  const r = await call(['new']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).title, 'My first doc');
  const v = await call(['validate'], r.stdout);
  assert.equal(v.status, 0, `${v.stdout}${v.stderr}`);
});
