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

const a = { title: 'Install', blocks: [{ type: 'heading', level: 3, text: 'Steps', id: 'install' }, { type: 'paragraph', text: 'Run the setup.' }] };
const b = { title: 'Use it', blocks: [{ type: 'paragraph', text: 'Open a doc.' }] };
const c = { blocks: [{ type: 'paragraph', text: 'Questions and answers.' }] };

test('merge --headings puts each title as an h2 above its blocks, and the merged doc validates', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fb, JSON.stringify(b));
    const r = await call(['merge', fa, fb, '--headings']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const merged = JSON.parse(r.stdout);
    assert.equal(merged.title, 'Install');
    assert.deepEqual(merged.blocks, [
      { type: 'heading', id: 'install-2', level: 2, content: [{ type: 'text', value: 'Install' }] },
      a.blocks[0],
      a.blocks[1],
      { type: 'heading', id: 'use-it', level: 2, content: [{ type: 'text', value: 'Use it' }] },
      b.blocks[0],
    ]);
    assert.deepEqual(validate(merged), { ok: true });
  }));

test('merge --headings --level 1 uses an untitled file name without .json; stdin with no title gets none', () =>
  inTmp(async (dir) => {
    const [fa, fc] = ['a.json', 'faq.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fc, JSON.stringify(c));
    const r = await call(['merge', fa, fc, '-', '--headings', '--level', '1'], JSON.stringify(c));
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(r.stdout);
    assert.deepEqual(
      merged.blocks.map((x) => (x.type === 'heading' ? `h${x.level} ${x.text ?? x.content[0].value}` : x.text)),
      ['h1 Install', 'h3 Steps', 'Run the setup.', 'h1 faq', 'Questions and answers.', 'Questions and answers.'],
    );
    assert.deepEqual(validate(merged), { ok: true });
  }));

test('merge without --headings adds no heading; --level 7 exits 2', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fb, JSON.stringify(b));
    const plain = await call(['merge', fa, fb]);
    assert.equal(plain.status, 0, plain.stderr);
    assert.deepEqual(JSON.parse(plain.stdout).blocks, [a.blocks[0], a.blocks[1], b.blocks[0]]);
    const bad = await call(['merge', fa, fb, '--headings', '--level', '7']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /--level takes a whole number from 1 to 6/);
    assert.equal(bad.stdout, '');
  }));
