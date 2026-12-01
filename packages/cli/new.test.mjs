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

test('new writes a starter doc that validate accepts, and refuses to overwrite it without --force', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-'));
  const file = path.join(dir, 'notes.json');

  const made = await call(['new', file, '--title', 'Harbour notes']);
  assert.equal(made.status, 0, made.stderr);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.title, 'Harbour notes');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'callout']);
  const valid = await call(['validate', file]);
  assert.equal(valid.status, 0, valid.stderr);

  const before = fs.readFileSync(file);
  const again = await call(['new', file, '--title', 'Other']);
  assert.equal(again.status, 2);
  assert.match(again.stderr, /notes\.json: already exists/);
  assert.deepEqual(fs.readFileSync(file), before);

  const forced = await call(['new', file, '--force']);
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, 'Untitled');

  const out = await call(['new']);
  assert.equal(out.status, 0, out.stderr);
  const piped = await call(['validate'], out.stdout);
  assert.equal(piped.status, 0, piped.stderr);
  fs.rmSync(dir, { recursive: true });
});
