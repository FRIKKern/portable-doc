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

const heading = (level, text) => ({ type: 'heading', level, text });
const toc = (items) => ({ type: 'toc', items });

test('toc --check names a stale doc on stdout, as format --check does, and is quiet about current docs in a folder', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toc-check-stream-'));
  try {
    const stale = path.join(dir, 'guide.json');
    const one = path.join(dir, 'notes.json');
    const two = path.join(dir, 'intro.json');
    fs.writeFileSync(stale, JSON.stringify({ blocks: [heading(1, 'Guide'), heading(2, 'Use'), toc([{ text: 'Old', level: 1, anchor: 'old' }])] }));
    fs.writeFileSync(one, JSON.stringify({ blocks: [heading(1, 'Notes'), toc([{ text: 'Notes', level: 1, anchor: 'notes' }])] }));
    fs.writeFileSync(two, JSON.stringify({ blocks: [heading(1, 'Intro'), toc([{ text: 'Intro', level: 1, anchor: 'intro' }])] }));

    const folder = await call(['toc', '--check', dir]);
    assert.equal(folder.status, 1);
    assert.equal(folder.stderr, '');
    assert.equal(folder.stdout, `${stale}: toc out of date at /blocks/2; run portable-doc toc --write\n`);

    const current = await call(['toc', '--check', one]);
    assert.equal(current.status, 0, current.stderr);
    assert.equal(current.stdout, `${one}: toc up to date\n`);
    assert.equal(current.stderr, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
