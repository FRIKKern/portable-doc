import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('new writes a starter doc that validate accepts, and will not overwrite it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-'));
  const file = path.join(dir, 'notes.json');

  const made = await call(['new', file, '--title', 'Harbour notes']);
  assert.equal(made.status, 0, made.stderr);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.title, 'Harbour notes');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'callout']);
  assert.deepEqual(validate(doc), { ok: true });
  const checked = await call(['validate', file]);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);

  const before = fs.readFileSync(file, 'utf8');
  const again = await call(['new', file, '--title', 'Other']);
  assert.equal(again.status, 2);
  assert.match(again.stderr, /notes\.json: already exists; --force overwrites it\n$/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);

  const forced = await call(['new', file, '--force']);
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, 'My first doc');
  fs.rmSync(dir, { recursive: true });
});

test('new with no file prints the starter doc to stdout', async () => {
  const r = await call(['new']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(validate(JSON.parse(r.stdout)), { ok: true });
  assert.equal((await call(['new', 'a.json', 'b.json'])).status, 2);
});
