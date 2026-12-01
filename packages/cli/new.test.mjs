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

test('new writes a starter doc that validate accepts, titled by --title, and refuses to overwrite it without --force', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-'));
  try {
    const file = path.join(dir, 'start.json');
    const made = await call(['new', file, '--title', 'Harbour notes']);
    assert.deepEqual([made.status, made.stdout, made.stderr], [0, '', '']);
    const text = fs.readFileSync(file, 'utf8');
    const doc = JSON.parse(text);
    assert.equal(doc.title, 'Harbour notes');
    assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'callout']);
    const valid = await call(['validate', file]);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);
    const current = await call(['upgrade', '--check', file]);
    assert.equal(current.status, 0, current.stdout + current.stderr);

    const again = await call(['new', file, '--title', 'Other']);
    assert.equal(again.status, 2);
    assert.equal(again.stderr, `${file}: already exists; give --force to overwrite it\n`);
    assert.equal(fs.readFileSync(file, 'utf8'), text);

    const forced = await call(['new', file, '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, 'Untitled');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('new with no file prints the doc, which validate accepts from stdin', async () => {
  const printed = await call(['new']);
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(JSON.parse(printed.stdout).title, 'Untitled');
  assert.deepEqual(await call(['new', '-']), printed);
  const valid = await call(['validate'], printed.stdout);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  assert.equal((await call(['new', 'a.json', 'b.json'])).status, 2);
});
