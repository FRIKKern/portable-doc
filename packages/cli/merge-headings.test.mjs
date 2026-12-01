import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-headings-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const a = { title: 'Getting started', blocks: [{ type: 'paragraph', text: 'Read this first.' }] };
const b = { title: 'Use it', blocks: [{ type: 'heading', level: 3, id: 'use-it', text: 'Use it' }, { type: 'paragraph', text: 'Chapter two.' }] };
const untitled = { blocks: [{ type: 'paragraph', text: 'No title here.' }] };

test('merge --headings puts each title as an h2 above its blocks, and the doc validates', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fb, JSON.stringify(b));
    const r = await call(['merge', fa, fb, '--headings']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const merged = JSON.parse(r.stdout);
    assert.deepEqual(merged.blocks, [
      { type: 'heading', id: 'getting-started', level: 2, text: 'Getting started' },
      { type: 'paragraph', text: 'Read this first.' },
      // b's own block keeps use-it; the added heading takes the next free id.
      { type: 'heading', id: 'use-it-2', level: 2, text: 'Use it' },
      { type: 'heading', level: 3, id: 'use-it', text: 'Use it' },
      { type: 'paragraph', text: 'Chapter two.' },
    ]);
    assert.deepEqual(validate(merged).errors, []);
  }));

test('merge --headings uses the file name without .json for an untitled doc, at --level 3', () =>
  inTmp(async (dir) => {
    const [fa, fu] = ['a.json', 'field-notes.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fu, JSON.stringify(untitled));
    const r = await call(['merge', fa, fu, '--headings', '--level', '3']);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(r.stdout);
    assert.deepEqual(merged.blocks[2], { type: 'heading', id: 'field-notes', level: 3, text: 'field-notes' });
    assert.equal(merged.blocks[0].level, 3);
    assert.deepEqual(validate(merged).errors, []);
  }));

test('merge --headings adds no heading for an untitled doc on stdin', () =>
  inTmp(async (dir) => {
    const fa = path.join(dir, 'a.json');
    fs.writeFileSync(fa, JSON.stringify(a));
    const r = await call(['merge', fa, '-', '--headings'], JSON.stringify(untitled));
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).blocks.map((x) => x.type), ['heading', 'paragraph', 'paragraph']);
  }));

test('merge without --headings adds no heading', () =>
  inTmp(async (dir) => {
    const [fa, fu] = ['a.json', 'u.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fu, JSON.stringify(untitled));
    const r = await call(['merge', fa, fu]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).blocks.map((x) => x.type), ['paragraph', 'paragraph']);
  }));

test('merge --level 7, 0 or without --headings exits 2', () =>
  inTmp(async (dir) => {
    const [fa, fu] = ['a.json', 'u.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fu, JSON.stringify(untitled));
    for (const args of [['--headings', '--level', '7'], ['--headings', '--level', '0'], ['--level', '3']]) {
      const r = await call(['merge', fa, fu, ...args]);
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stdout, '');
    }
  }));
