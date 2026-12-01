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

test('toc --check and --write over a folder name and fix only the stale doc, leaving a doc without a toc alone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toc-many-'));
  try {
    const sub = path.join(dir, 'guides');
    fs.mkdirSync(sub);
    const stale = path.join(sub, 'stale.json');
    const fresh = path.join(dir, 'fresh.json');
    const plain = path.join(dir, 'plain.json');
    fs.writeFileSync(stale, JSON.stringify({ blocks: [heading(1, 'Guide'), toc([{ text: 'Old', level: 1, anchor: 'old' }]), heading(2, 'Use')] }));
    fs.writeFileSync(fresh, JSON.stringify({ blocks: [heading(1, 'Notes'), toc([{ text: 'Notes', level: 1, anchor: 'notes' }])] }));
    const plainText = JSON.stringify({ blocks: [heading(1, 'Plain'), { type: 'paragraph', text: 'No toc here.' }] });
    fs.writeFileSync(plain, plainText);
    const freshText = fs.readFileSync(fresh, 'utf8');

    const checked = await call(['toc', '--check', dir]);
    assert.equal(checked.status, 1, checked.stderr);
    assert.equal(checked.stderr, `${stale}: toc out of date at /blocks/1; run portable-doc toc --write\n`);
    assert.match(checked.stdout, /fresh\.json: toc up to date/);
    assert.doesNotMatch(checked.stdout + checked.stderr, /plain\.json/);

    const wrote = await call(['toc', '--write', dir]);
    assert.equal(wrote.status, 0, wrote.stderr);
    assert.match(wrote.stdout, /stale\.json: wrote the toc at \/blocks\/1/);
    assert.doesNotMatch(wrote.stdout, /fresh\.json: wrote/);
    assert.deepEqual(JSON.parse(fs.readFileSync(stale, 'utf8')).blocks[1].items.map((it) => it.text), ['Guide', 'Use']);
    assert.equal(fs.readFileSync(fresh, 'utf8'), freshText);
    assert.equal(fs.readFileSync(plain, 'utf8'), plainText);

    const again = await call(['toc', '--check', dir]);
    assert.equal(again.status, 0, again.stderr);

    // A file named on its own still gets a toc, even next to a folder.
    const named = await call(['toc', '--check', plain, sub]);
    assert.equal(named.status, 1);
    assert.match(named.stderr, /plain\.json: toc out of date/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('many files without --check or --write is a usage error, and a folder with no toc is not a pass', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toc-many-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ blocks: [heading(1, 'A')] }));
    assert.equal((await call(['toc', dir])).status, 2);
    const none = await call(['toc', '--check', dir]);
    assert.equal(none.status, 2);
    assert.match(none.stderr, /no doc with a toc block/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
