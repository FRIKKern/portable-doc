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

// Intro: 1 block, 3 words. Install: 4 blocks, 11 words. Use it: 2 blocks, 5 words.
const doc = {
  title: 'Guide',
  blocks: [
    { type: 'paragraph', text: 'Read this first.' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Run the installer now.' },
    { type: 'heading', level: 3, text: 'On a Mac' },
    { type: 'paragraph', text: 'Use the package.' },
    { type: 'heading', level: 2, text: 'Use it' },
    { type: 'paragraph', text: 'Open a doc.' },
  ],
};

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-dry-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The printed lines as cells: the columns are set apart by two or more spaces. */
const cells = (stdout) => stdout.trimEnd().split('\n').map((l) => l.split(/ {2,}/));

test('split --dry-run --index lists four files with blocks and words and writes nothing', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    const out = path.join(dir, 'parts');
    const r = await call(['split', file, '-o', out, '--index', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const rows = cells(r.stdout);
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.slice(0, 3), [
      [path.join(out, '00-intro.json'), '1 block', '3 words'],
      [path.join(out, '01-install.json'), '4 blocks', '11 words'],
      [path.join(out, '02-use-it.json'), '2 blocks', '5 words'],
    ]);
    assert.equal(rows[3][0], path.join(out, 'index.json'));
    assert.match(rows[3][1], /^\d+ blocks?$/);
    assert.match(rows[3][2], /^\d+ words?$/);
    assert.equal(fs.existsSync(out), false);

    const level3 = await call(['split', file, '-o', out, '--level', '3', '--dry-run']);
    assert.equal(level3.status, 0, level3.stderr);
    assert.deepEqual(cells(level3.stdout), [
      [path.join(out, '00-intro.json'), '3 blocks', '8 words'],
      [path.join(out, '01-on-a-mac.json'), '4 blocks', '11 words'],
    ]);
    assert.equal(fs.existsSync(out), false);
  }));

test('split --dry-run marks a file already there and leaves it as it was', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    const out = path.join(dir, 'parts');
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, '01-install.json'), 'kept');
    const r = await call(['split', file, '-o', out, '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(cells(r.stdout), [
      [path.join(out, '00-intro.json'), '1 block', '3 words'],
      [path.join(out, '01-install.json'), '4 blocks', '11 words', 'exists, --force replaces it'],
      [path.join(out, '02-use-it.json'), '2 blocks', '5 words'],
    ]);
    assert.deepEqual(fs.readdirSync(out), ['01-install.json']);
    assert.equal(fs.readFileSync(path.join(out, '01-install.json'), 'utf8'), 'kept');
  }));

test('split --dry-run --json rows carry the numbers stats counts in the files a split writes', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    const out = path.join(dir, 'parts');
    const r = await call(['split', file, '-o', out, '--index', '--dry-run', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const rows = JSON.parse(r.stdout);
    assert.deepEqual(rows.slice(0, 3), [
      { file: path.join(out, '00-intro.json'), blocks: 1, words: 3, exists: false },
      { file: path.join(out, '01-install.json'), blocks: 4, words: 11, exists: false },
      { file: path.join(out, '02-use-it.json'), blocks: 2, words: 5, exists: false },
    ]);
    assert.equal(fs.existsSync(out), false);

    const text = await call(['split', file, '-o', out, '--index', '--dry-run']);
    assert.deepEqual(cells(text.stdout), rows.map((o) => [o.file, `${o.blocks} block${o.blocks === 1 ? '' : 's'}`, `${o.words} word${o.words === 1 ? '' : 's'}`]));

    assert.equal((await call(['split', file, '-o', out, '--index'])).status, 0);
    for (const o of rows) {
      const s = await call(['stats', '--json', o.file]);
      assert.equal(s.status, 0, s.stderr);
      const { blocks, words } = JSON.parse(s.stdout);
      assert.deepEqual({ blocks, words }, { blocks: o.blocks, words: o.words }, o.file);
    }
  }));

test('split --dry-run keeps the refusals, and --json needs --dry-run', () =>
  inTmp(async (dir) => {
    const out = path.join(dir, 'parts');
    assert.equal((await call(['split', '-o', out, '--dry-run'], JSON.stringify({ blocks: [] }))).status, 2);
    assert.equal((await call(['split', '-o', out, '--dry-run', '--level', '7'], JSON.stringify(doc))).status, 2);
    assert.equal((await call(['split', '-o', out, '--dry-run'], '{"blocks": [], "blocks": [{"type": "paragraph", "text": "a"}]}')).status, 2);
    assert.equal((await call(['split', '-o', out, '--json'], JSON.stringify(doc))).status, 2);
    assert.equal(fs.existsSync(out), false);
  }));
