// SPDX-License-Identifier: Apache-2.0
// portable-doc lock and unlock: freeze a block or a heading's section with a reason in meta.locks, list the locks, take them off.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-cmd-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (id, text) => ({ id, type: 'paragraph', text });
const GUIDE = {
  title: 'Guide',
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Guide' },
    para('p1', 'Read this first.'),
    { id: 'legal', type: 'heading', level: 2, text: 'Legal' },
    para('terms', 'These terms bind you and us alike from the day you sign.'),
    { type: 'paragraph', text: 'No warranty.' },
    { id: 'use', type: 'heading', level: 2, text: 'Use' },
    para('daily', 'Use it daily.'),
  ],
};

let n = 0;
/** A fresh folder holding guide.json; its path. */
function folder() {
  const dir = path.join(tmp, String(n++));
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'guide.json'), `${JSON.stringify(GUIDE, null, 2)}\n`);
  return dir;
}

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'));

test('lock guide.json#legal --section --reason locks every block of the section and keeps the reason; unlock clears them', async () => {
  const dir = folder();
  const r = await call(dir, ['lock', 'guide.json#legal', '--section', '--reason', 'approved by counsel', '--date', '2026-12-01']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'guide.json: locked 3 blocks at legal, reason kept\n');
  const locked = read(dir);
  assert.deepEqual(locked.blocks.map((b) => b.locked === true), [false, false, true, true, true, false, false]);
  const kept = { reason: 'approved by counsel', date: '2026-12-01' };
  assert.deepEqual(locked.meta.locks, { legal: kept, terms: kept, '/blocks/4': kept });
  // Laid out as format lays it out.
  assert.equal(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'), `${JSON.stringify(locked, null, 2)}\n`);

  const again = await call(dir, ['lock', 'guide.json', '#legal', '--section']);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /nothing to lock/);

  const u = await call(dir, ['unlock', 'guide.json#legal', '--section']);
  assert.equal(u.status, 0, u.stderr);
  assert.equal(u.stdout, 'guide.json: unlocked 3 blocks at legal\n');
  assert.deepEqual(read(dir), GUIDE);
});

test('lock --list shows each locked block with its doc, path, first words and reason', async () => {
  const dir = folder();
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.renameSync(path.join(dir, 'guide.json'), path.join(dir, 'docs', 'guide.json'));
  assert.equal((await call(dir, ['lock', '--list', 'docs'])).stdout, 'no locked blocks\n');
  assert.equal((await call(dir, ['lock', 'docs/guide.json#terms', '--reason', 'signed', '--date', '2026-12-01'])).status, 0);
  assert.equal((await call(dir, ['lock', 'docs/guide.json#use'])).status, 0);
  const r = await call(dir, ['lock', '--list', 'docs']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [`${path.join('docs', 'guide.json')}  /blocks/3  These terms bind you and us alike from …  (signed)`, `${path.join('docs', 'guide.json')}  /blocks/5  Use`, ''].join('\n'));
});

test('a block path works as a target, and its reason is kept under the path when the block has no id', async () => {
  const dir = folder();
  const r = await call(dir, ['lock', 'guide.json#/blocks/4', '--reason', 'final', '--date', '2026-12-01']);
  assert.equal(r.status, 0, r.stderr);
  const doc = read(dir);
  assert.equal(doc.blocks[4].locked, true);
  assert.deepEqual(doc.meta.locks, { '/blocks/4': { reason: 'final', date: '2026-12-01' } });
  assert.equal((await call(dir, ['unlock', 'guide.json#/blocks/4'])).status, 0);
  assert.deepEqual(read(dir), GUIDE);
});

test('an unknown anchor exits 2 naming the closest, and writes nothing', async () => {
  const dir = folder();
  const before = fs.readFileSync(path.join(dir, 'guide.json'), 'utf8');
  const r = await call(dir, ['lock', 'guide.json#legl', '--section']);
  assert.equal(r.status, 2);
  assert.equal(r.stderr, 'guide.json: no section legl\nDid you mean legal?\n');
  assert.equal((await call(dir, ['lock', 'guide.json#termz'])).stderr, 'guide.json: no block termz\nDid you mean terms?\n');
  assert.equal(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'), before);
  assert.equal((await call(dir, ['lock', 'guide.json'])).status, 2);
  assert.equal((await call(dir, ['lock', 'guide.json#legal', '--date', 'today', '--reason', 'x'])).status, 2);
});
