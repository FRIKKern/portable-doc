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

const doc = {
  title: 'Guide',
  blocks: [
    { type: 'paragraph', text: 'Read this first.' },
    { type: 'heading', level: 2, text: 'A' },
    { type: 'paragraph', text: 'About a.' },
    { type: 'heading', level: 3, text: 'Inside a' },
    { type: 'heading', level: 2, text: 'B' },
    { type: 'paragraph', text: 'About b.' },
  ],
};

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('split writes 00-intro, 01-a and 02-b that each validate and together hold every block once', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    assert.equal((await call(['validate', file])).status, 0);
    const out = path.join(dir, 'parts');
    const r = await call(['split', file, '--level', '2', '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    const names = ['00-intro.json', '01-a.json', '02-b.json'];
    assert.deepEqual(fs.readdirSync(out).sort(), names);
    assert.equal(r.stdout, names.map((n) => `${path.join(out, n)}\n`).join(''));
    const parts = names.map((n) => JSON.parse(fs.readFileSync(path.join(out, n), 'utf8')));
    assert.deepEqual(parts.map((p) => p.title), ['Guide', 'Guide — A', 'Guide — B']);
    assert.deepEqual(parts.flatMap((p) => p.blocks), doc.blocks);
    for (const n of names) {
      const v = await call(['validate', path.join(out, n)]);
      assert.equal(v.status, 0, `${n}: ${v.stdout}${v.stderr}`);
    }
  }));

test('split exits 2 and writes nothing when a part is already there, unless --force', () =>
  inTmp(async (dir) => {
    const out = path.join(dir, 'parts');
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, '01-a.json'), 'kept');
    const r = await call(['split', '-o', out], JSON.stringify(doc));
    assert.equal(r.status, 2);
    assert.match(r.stderr, /01-a\.json: already there/);
    assert.deepEqual(fs.readdirSync(out), ['01-a.json']);
    assert.equal(fs.readFileSync(path.join(out, '01-a.json'), 'utf8'), 'kept');
    const forced = await call(['split', '-o', out, '--force'], JSON.stringify(doc));
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, '01-a.json'), 'utf8')).title, 'Guide — A');
  }));

test('split needs -o and a level from 1 to 6', async () => {
  assert.equal((await call(['split'], JSON.stringify(doc))).status, 2);
  assert.equal((await call(['split', '-o', 'x', '--level', '7'], JSON.stringify(doc))).status, 2);
});

test('split exits 2 naming line and column, and writes nothing, for a number or repeated key JSON.parse would not keep', () =>
  inTmp(async (dir) => {
    const out = path.join(dir, 'parts');
    const big = '{"blocks": [\n  {"type": "paragraph", "text": "Tide.", "count": 12345678901234567890}\n]}\n';
    const r = await call(['split', '-o', out], big);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^<stdin>: left as it is, as a rewrite would change a value at line 2, column 51: the number 12345678901234567890 cannot be kept exactly/);
    const twice = await call(['split', '-o', out], '{"blocks": [{"type": "paragraph", "text": "a", "text": "b"}]}');
    assert.equal(twice.status, 2);
    assert.match(twice.stderr, /line 1, column 48: the key "text" appears twice in one object/);
    assert.equal(fs.existsSync(out), false);
  }));
