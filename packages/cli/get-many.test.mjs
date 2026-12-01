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

const intro = { id: 'intro', type: 'paragraph', text: 'Bring fuel.' };
const setup = { id: 'setup', type: 'paragraph', text: 'Pitch the tent.' };
const blocks = [{ type: 'heading', level: 1, text: 'Get started' }, intro, setup];

/** Runs `fn` with the path of a temp file holding the doc, then removes the folder. */
async function withDoc(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'get-many-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify({ blocks }));
    return await fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('get with two keys prints a JSON list of both blocks, in key order', () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'setup', 'intro']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [setup, intro]);
  }));

test('get with two keys and --format text prints both texts with a blank line between', () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'intro', '/blocks/2', '--format', 'text']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'Bring fuel.\n\nPitch the tent.\n');
  }));

test('get with two keys and --path prints one path per line', () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'intro', 'setup', '--path']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '/blocks/1\n/blocks/2\n');
  }));

test('get with a key that names nothing prints the rest, names it on stderr and exits 1', () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'intro', 'nope']);
    assert.equal(r.status, 1);
    assert.deepEqual(JSON.parse(r.stdout), [intro]);
    assert.match(r.stderr, /no block with id nope/);
  }));

test('get with one key still prints the block alone', () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'intro']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), intro);
  }));
