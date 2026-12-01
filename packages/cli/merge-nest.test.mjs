import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { lint } from './commands/lint.js';
import { upgraded } from './commands/upgrade.js';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-nest-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const words = (value) => [{ type: 'text', value }];
const guide = (title, key) => ({
  title,
  blocks: [
    { type: 'heading', id: `${key}-top`, level: 1, content: words(`${title} overview`) },
    { type: 'paragraph', content: words('Read this first.') },
    { type: 'heading', id: `${key}-steps`, level: 2, content: words('Steps') },
    { type: 'paragraph', content: words('Do the steps.') },
  ],
});

function twoGuides(dir) {
  const files = ['a.json', 'b.json'].map((n) => path.join(dir, n));
  fs.writeFileSync(files[0], JSON.stringify(guide('Install', 'install')));
  fs.writeFileSync(files[1], JSON.stringify(guide('Use it', 'use')));
  return files;
}

const outline = (blocks) => blocks.filter((b) => b.type === 'heading').map((b) => `h${b.level} ${b.content[0].value}`);

test('merge --headings writes its headings with content, so upgrade finds no old name in the result', () =>
  inTmp(async (dir) => {
    const r = await call(['merge', ...twoGuides(dir), '--headings']);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(r.stdout);
    assert.deepEqual(merged.blocks[0], { type: 'heading', id: 'install', level: 2, content: words('Install') });
    assert.deepEqual(upgraded(merged).changed, []);
  }));

test('merge --headings --nest gives an h2 per input with its h1 as h3 and h2 as h4, and lint finds no heading jump', () =>
  inTmp(async (dir) => {
    const r = await call(['merge', ...twoGuides(dir), '--headings', '--nest']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const merged = JSON.parse(r.stdout);
    assert.deepEqual(outline(merged.blocks), ['h2 Install', 'h3 Install overview', 'h4 Steps', 'h2 Use it', 'h3 Use it overview', 'h4 Steps']);
    assert.deepEqual(lint(merged.blocks).filter((p) => p.rule === 'heading-jump'), []);
    assert.deepEqual(upgraded(merged).changed, []);
  }));

test('merge --headings --level 5 --nest holds a heading at h6 and names it on stderr', () =>
  inTmp(async (dir) => {
    const [fa, fb] = twoGuides(dir);
    const r = await call(['merge', fa, fb, '--headings', '--level', '5', '--nest']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(outline(JSON.parse(r.stdout).blocks), ['h5 Install', 'h6 Install overview', 'h6 Steps', 'h5 Use it', 'h6 Use it overview', 'h6 Steps']);
    assert.equal(r.stderr, `${fa}: /blocks/2: heading h2 held at h6, the deepest level\n${fb}: /blocks/2: heading h2 held at h6, the deepest level\n`);
  }));

test('merge --nest without --headings exits 2 and writes nothing', () =>
  inTmp(async (dir) => {
    const r = await call(['merge', ...twoGuides(dir), '--nest']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--nest goes with --headings/);
    assert.equal(r.stdout, '');
  }));
