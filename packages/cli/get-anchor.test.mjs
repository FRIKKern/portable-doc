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

const blocks = [
  { type: 'heading', level: 1, text: 'Get started' },
  { type: 'heading', level: 2, text: 'Setup' },
  { type: 'paragraph', text: 'Bring fuel.' },
  { type: 'heading', level: 2, text: 'Setup' },
  { type: 'heading', level: 2, text: 'Note' },
];

/** Runs `fn` with the path of a temp file holding the doc, then removes the folder. */
async function withDoc(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'get-anchor-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify({ blocks }));
    return await fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("get '#get-started' prints the heading with that anchor, though it has no id", () =>
  withDoc(async (file) => {
    const r = await call(['get', file, '#get-started']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), blocks[0]);
  }));

test("get 'setup-2', with no '#', prints the second Setup heading", () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'setup-2']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), blocks[3]);
    const first = await call(['get', file, '#setup']);
    assert.deepEqual(JSON.parse(first.stdout), blocks[1]);
  }));

test("get '#nope' exits 1 naming the closest anchor", () =>
  withDoc(async (file) => {
    const r = await call(['get', file, '#nope']);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /: no heading with anchor #nope\nDid you mean #note\?\n$/);
  }));
