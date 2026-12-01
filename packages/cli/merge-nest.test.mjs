import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { upgraded } from './commands/upgrade.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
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
const guide = (name) => ({
  title: name,
  blocks: [
    { type: 'heading', id: `${name}-top`, level: 1, content: words(`${name} guide`) },
    { type: 'heading', id: `${name}-steps`, level: 2, content: words('Steps') },
    { type: 'paragraph', content: words(`Run ${name}.`) },
  ],
});

/** Two guides, each an h1 and an h2, written to `dir`: their paths. */
function twoGuides(dir) {
  return ['install', 'usage'].map((name) => {
    const file = path.join(dir, `${name}.json`);
    fs.writeFileSync(file, JSON.stringify(guide(name)));
    return file;
  });
}

const levels = (blocks) => blocks.filter((b) => b.type === 'heading').map((b) => `h${b.level} ${b.content[0].value}`);

test('merge --headings writes its headings with content, so upgrade finds no old name in the result', () =>
  inTmp(async (dir) => {
    const r = await call(['merge', ...twoGuides(dir), '--headings']);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(r.stdout);
    assert.deepEqual(merged.blocks[0], { type: 'heading', id: 'install', level: 2, content: words('install') });
    assert.deepEqual(upgraded(merged).changed, []);
    assert.deepEqual(validate(merged), { ok: true });
  }));

test('merge --headings --nest puts each guide at h2, its h1 at h3 and its h2 at h4, and lint finds no heading jump', () =>
  inTmp(async (dir) => {
    const r = await call(['merge', ...twoGuides(dir), '--headings', '--nest']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const merged = JSON.parse(r.stdout);
    assert.deepEqual(levels(merged.blocks), ['h2 install', 'h3 install guide', 'h4 Steps', 'h2 usage', 'h3 usage guide', 'h4 Steps']);
    assert.deepEqual(lint(merged.blocks).filter((p) => p.rule === 'heading-jump'), []);
    assert.deepEqual(upgraded(merged).changed, []);
  }));

test('merge --headings --level 5 --nest holds a heading at h6 and names it on stderr', () =>
  inTmp(async (dir) => {
    const [a, b] = twoGuides(dir);
    const r = await call(['merge', a, b, '--headings', '--level', '5', '--nest']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(levels(JSON.parse(r.stdout).blocks), ['h5 install', 'h6 install guide', 'h6 Steps', 'h5 usage', 'h6 usage guide', 'h6 Steps']);
    assert.equal(r.stderr, `${a}: /blocks/1: heading h2 -> h6, the deepest level, not h7\n${b}: /blocks/1: heading h2 -> h6, the deepest level, not h7\n`);
  }));

test('merge --nest without --headings exits 2 and writes nothing', () =>
  inTmp(async (dir) => {
    const r = await call(['merge', ...twoGuides(dir), '--nest']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--nest goes with --headings/);
    assert.equal(r.stdout, '');
  }));
