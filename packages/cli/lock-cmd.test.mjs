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

const para = (id, text) => ({ id, type: 'paragraph', text });
const GUIDE = {
  title: 'Guide',
  meta: { author: 'Ana' },
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Guide' },
    para('welcome', 'Welcome to the harbour.'),
    { type: 'heading', level: 2, text: 'Legal' },
    para('terms', 'The harbour terms apply to every berth.'),
    { type: 'section', blocks: [{ type: 'paragraph', text: 'Fees are paid in advance.' }] },
    { id: 'use', type: 'heading', level: 2, text: 'Use' },
    para('daily', 'Use it daily.'),
  ],
};

/** Runs `fn` with a temp folder holding guide.json, then removes the folder. */
async function withGuide(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
  try {
    const file = path.join(dir, 'guide.json');
    fs.writeFileSync(file, JSON.stringify(GUIDE, null, 2));
    return await fn(file, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const readDoc = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const lockedPaths = (doc) => [
  ...doc.blocks.flatMap((b, i) => (b.locked === true ? [`/blocks/${i}`] : [])),
  ...doc.blocks.flatMap((b, i) => (b.blocks ?? []).flatMap((c, k) => (c.locked === true ? [`/blocks/${i}/blocks/${k}`] : []))),
];

test('lock #legal --section --reason locks every block of that section and records the reason and date', () =>
  withGuide(async (file) => {
    const r = await call(['lock', `${file}#legal`, '--section', '--reason', 'approved by counsel', '--date', '2026-12-01']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /: locked 4 blocks at legal\n$/);
    const doc = readDoc(file);
    assert.deepEqual(lockedPaths(doc), ['/blocks/2', '/blocks/3', '/blocks/4', '/blocks/4/blocks/0']);
    const entry = { reason: 'approved by counsel', date: '2026-12-01' };
    // Keyed by the block's id, by its path when it has none; the rest of meta kept.
    assert.deepEqual(doc.meta, { author: 'Ana', locks: { '/blocks/2': entry, terms: entry, '/blocks/4': entry, '/blocks/4/blocks/0': entry } });
    assert.deepEqual(doc.blocks.slice(5), GUIDE.blocks.slice(5));
  }));

test('unlock --section clears the locks and their reasons, and meta is as it was', () =>
  withGuide(async (file) => {
    assert.equal((await call(['lock', `${file}#legal`, '--section', '--reason', 'approved by counsel', '--date', '2026-12-01'])).status, 0);
    const r = await call(['unlock', `${file}#legal`, '--section']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /: unlocked 4 blocks at legal\n$/);
    assert.deepEqual(readDoc(file), GUIDE);
  }));

test('lock --list names each locked block with its doc, path, first words and reason', () =>
  withGuide(async (file, dir) => {
    assert.equal((await call(['lock', `${file}#terms`, '--reason', 'approved by counsel', '--date', '2026-12-01'])).status, 0);
    assert.equal((await call(['lock', file, 'daily'])).status, 0);
    // A JSON file in the folder that is no doc is passed over; named on its own it exits 2.
    fs.writeFileSync(path.join(dir, 'package.json'), '{ "name": "site" }\n');
    assert.equal((await call(['lock', '--list', path.join(dir, 'package.json')])).status, 2);
    const r = await call(['lock', '--list', dir]);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trimEnd().split('\n');
    assert.equal(lines.length, 2, r.stdout);
    assert.match(lines[0], /guide\.json \/blocks\/3 {2}The harbour terms apply to every berth\. {2}approved by counsel \(2026-12-01\)$/);
    assert.match(lines[1], /guide\.json \/blocks\/6 {2}Use it daily\.$/);
    assert.equal((await call(['unlock', `${file}#terms`])).status, 0);
    assert.equal((await call(['unlock', `${file}#daily`])).status, 0);
    assert.equal((await call(['lock', '--list', dir])).stdout, 'no locked blocks\n');
  }));

test('a block path works as a target, a nested one too', () =>
  withGuide(async (file) => {
    const r = await call(['lock', `${file}#/blocks/4/blocks/0`]);
    assert.equal(r.status, 0, r.stderr);
    const doc = readDoc(file);
    assert.deepEqual(lockedPaths(doc), ['/blocks/4/blocks/0']);
    // No --reason, no meta.locks entry.
    assert.deepEqual(doc.meta, GUIDE.meta);
    assert.equal((await call(['unlock', file, '/blocks/4/blocks/0'])).status, 0);
    assert.deepEqual(readDoc(file), GUIDE);
  }));

test('an unknown anchor exits 2 naming the closest, and the doc is not touched', () =>
  withGuide(async (file) => {
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['lock', `${file}#legl`, '--section']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no block legl\nDid you mean #legal\?/);
    const p = await call(['lock', `${file}#terms`, '--section']);
    assert.equal(p.status, 2);
    assert.match(p.stderr, /terms is no top-level heading/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }));
