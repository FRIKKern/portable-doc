import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('upgrade --check lists under each file its old fields, by path, with their current names, and exits 1', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-check-lines-'));
  try {
    const x = path.join(dir, 'x.json');
    fs.writeFileSync(x, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Tide tables' }] }));
    const r = await call(['upgrade', '--check', x]);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, `${x}: old names\n${x}: /blocks/0: text -> content\n`);
    assert.equal(r.stderr, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('upgrade --check prints nothing and exits 0 for a current doc, and exits 1 when any file in a folder has old names', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-check-lines-'));
  try {
    const current = path.join(dir, 'current.json');
    fs.writeFileSync(current, JSON.stringify({ blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Tide tables' }] }] }));
    const clean = await call(['upgrade', '--check', current]);
    assert.equal(clean.status, 0, clean.stderr);
    assert.equal(clean.stdout, '');

    const old = path.join(dir, 'old.json');
    fs.writeFileSync(old, JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Moor at dusk.' }] }, { type: 'code', code: 'echo moor' }] }));
    const folder = await call(['upgrade', '--check', dir]);
    assert.equal(folder.status, 1, folder.stderr);
    assert.equal(folder.stdout, `${old}: old names\n${old}: /blocks/1: code -> value\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
