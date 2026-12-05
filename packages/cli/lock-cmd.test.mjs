// SPDX-License-Identifier: Apache-2.0
// lock and unlock: lock <file>#<anchor> --section --reason sets locked: true on every block of the section and keeps
// the reason in meta.locks; unlock clears both; lock --list names each locked block with its reason; a block path is
// a target too; an unknown anchor names the closest.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const para = (id, text) => ({ type: 'paragraph', id, text });
const GUIDE = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 1, id: 'guide', text: 'Guide' },
    para('intro', 'Read this first.'),
    { type: 'heading', level: 2, id: 'legal', text: 'Legal' },
    para('terms', 'You agree to the terms of use.'),
    { type: 'paragraph', text: 'Liability is limited to the fee paid.' },
    { type: 'heading', level: 2, id: 'help', text: 'Help' },
    para('ask', 'Ask the desk.'),
  ],
};

function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lock-cmd-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(GUIDE, null, 2));
  return dir;
}
const readJson = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'));
const lockedPaths = (doc) => doc.blocks.flatMap((b, i) => (b.locked === true ? [`/blocks/${i}`] : []));

test('lock --section --reason locks every block of the section and keeps the reason; unlock clears them', async () => {
  const dir = folder();
  const r = await call(dir, ['lock', 'guide.json#legal', '--section', '--reason', 'approved by counsel', '--date', '2026-12-01']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /guide\.json: locked legal, 3 blocks \(approved by counsel, 2026-12-01\)/);
  const doc = readJson(dir);
  assert.deepEqual(lockedPaths(doc), ['/blocks/2', '/blocks/3', '/blocks/4']);
  const lock = { reason: 'approved by counsel', date: '2026-12-01' };
  assert.deepEqual(doc.meta.locks, { legal: lock, terms: lock, '/blocks/4': lock });
  assert.ok(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8').endsWith('}\n'), 'written as format writes it');

  const list = await call(dir, ['lock', '--list', '.']);
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(list.stdout.trim().split('\n'), [
    'guide.json /blocks/2 "Legal": approved by counsel (2026-12-01)',
    'guide.json /blocks/3 "You agree to the terms of use.": approved by counsel (2026-12-01)',
    'guide.json /blocks/4 "Liability is limited to the fee paid.": approved by counsel (2026-12-01)',
  ]);

  const off = await call(dir, ['unlock', 'guide.json#legal', '--section']);
  assert.equal(off.status, 0, off.stderr);
  const after = readJson(dir);
  assert.deepEqual(lockedPaths(after), []);
  assert.equal(after.meta.locks, undefined);
  assert.equal((await call(dir, ['lock', '--list', '.'])).stdout, 'no locked blocks\n');
});

test('a block path or an id is a target of its own, and the lock without --reason keeps no reason', async () => {
  const dir = folder();
  assert.equal((await call(dir, ['lock', 'guide.json#/blocks/6'])).status, 0);
  assert.equal((await call(dir, ['lock', 'guide.json', 'intro'])).status, 0);
  const doc = readJson(dir);
  assert.deepEqual(lockedPaths(doc), ['/blocks/1', '/blocks/6']);
  assert.equal(doc.meta, undefined);
  const list = await call(dir, ['lock', '--list', 'guide.json']);
  assert.deepEqual(list.stdout.trim().split('\n'), ['guide.json /blocks/1 "Read this first."', 'guide.json /blocks/6 "Ask the desk."']);
  assert.equal((await call(dir, ['unlock', 'guide.json#/blocks/6'])).status, 0);
  assert.deepEqual(lockedPaths(readJson(dir)), ['/blocks/1']);
});

test('an unknown anchor exits 2 naming the closest and writes nothing', async () => {
  const dir = folder();
  const before = fs.readFileSync(path.join(dir, 'guide.json'), 'utf8');
  const r = await call(dir, ['lock', 'guide.json#legl', '--section']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /guide\.json: no section legl\nDid you mean legal\?/);
  const one = await call(dir, ['unlock', 'guide.json#termz']);
  assert.equal(one.status, 2);
  assert.match(one.stderr, /no block termz\nDid you mean terms\?/);
  assert.equal(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'), before);
});
