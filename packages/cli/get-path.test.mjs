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
  { type: 'callout', slots: { body: [{ id: 'intro', type: 'paragraph', text: 'Bring fuel.' }] } },
  { type: 'heading', level: 2, text: 'Setup' },
];

/** Runs `fn` with the path of a temp file holding the doc, then removes the folder. */
async function withDoc(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'get-path-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify({ blocks }));
    return await fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('get intro --path prints the nested block\'s path and a newline', () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'intro', '--path']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '/blocks/1/slots/body/0\n');
  }));

test("get '#setup' --path prints the heading's path, and a path key gives itself back", () =>
  withDoc(async (file) => {
    const r = await call(['get', file, '#setup', '--path']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '/blocks/2\n');
    const again = await call(['get', file, '/blocks/1/slots/body/0', '--path']);
    assert.equal(again.stdout, '/blocks/1/slots/body/0\n');
  }));

test('get intro --path --format json is a usage error', () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'intro', '--path', '--format', 'json']);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /--path prints a path, so it takes no --format/);
  }));

test('get nope --path exits 1 naming the closest id, printing no path', () =>
  withDoc(async (file) => {
    const r = await call(['get', file, 'intrp', '--path']);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /: no block with id intrp\nDid you mean intro\?\n$/);
    const none = await call(['get', file, 'nope', '--path']);
    assert.equal(none.status, 1);
    assert.equal(none.stdout, '');
  }));
