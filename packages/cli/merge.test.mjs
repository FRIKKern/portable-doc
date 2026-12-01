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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const a = { title: 'Guide', meta: { lang: 'en' }, blocks: [{ type: 'heading', level: 2, text: 'Start', id: 'intro' }, { type: 'paragraph', text: 'Read this first.' }] };
const b = {
  title: 'Use it',
  blocks: [
    { type: 'paragraph', text: 'Chapter two.' },
    { type: 'section', id: 'use', blocks: [{ type: 'paragraph', text: 'Inside.', id: 'intro' }] },
  ],
};

test('merge joins two docs that both hold id intro, one nested, into a doc that validates, with intro and intro-2, and lists the rename', () =>
  inTmp(async (dir) => {
    const [fa, fb, out] = ['a.json', 'b.json', 'all.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fb, JSON.stringify(b));
    const r = await call(['merge', fa, fb, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, `${fb}: /blocks/1/blocks/0: id intro -> intro-2\n${fb}: title Use it left out\n`);
    const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(merged.title, 'Guide');
    assert.deepEqual(merged.meta, { lang: 'en' });
    assert.equal(merged.blocks.length, 4);
    assert.equal(merged.blocks[0].id, 'intro');
    assert.equal(merged.blocks[3].blocks[0].id, 'intro-2');
    const v = await call(['validate', out]);
    assert.equal(v.status, 0, `${v.stdout}${v.stderr}`);
  }));

test('merge exits 2 and leaves the input as it was when -o names an input', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fb, JSON.stringify(b));
    const r = await call(['merge', fa, fb, '-o', fb]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /overwrite an input/);
    assert.equal(fs.readFileSync(fb, 'utf8'), JSON.stringify(b));
  }));

test('merge needs two or more files', async () => {
  assert.equal((await call(['merge', 'a.json'])).status, 2);
});
