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

const text = (value) => [{ type: 'text', value }];
const a = { title: 'Getting started', blocks: [{ type: 'paragraph', id: 'getting-started', content: text('Read this first.') }] };
const b = { title: 'Daily use', blocks: [{ type: 'paragraph', content: text('Open it each morning.') }] };
const plain = { blocks: [{ type: 'paragraph', content: text('No title here.') }] };

test('merge --headings puts each title as an h2 above its blocks, keeps input ids, and the doc validates', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fb, JSON.stringify(b));
    const r = await call(['merge', fa, fb, '--headings']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const doc = JSON.parse(r.stdout);
    assert.deepEqual(doc.blocks, [
      { type: 'heading', id: 'getting-started-2', level: 2, content: text('Getting started') },
      a.blocks[0],
      { type: 'heading', id: 'daily-use', level: 2, content: text('Daily use') },
      b.blocks[0],
    ]);
    assert.equal(doc.title, 'Getting started');
    assert.deepEqual(validate(doc), { ok: true });

    const plainMerge = await call(['merge', fa, fb]);
    assert.deepEqual(JSON.parse(plainMerge.stdout).blocks, [a.blocks[0], b.blocks[0]]);
  }));

test('merge --headings uses the file name for an untitled doc, --level sets the level, stdin gets none', () =>
  inTmp(async (dir) => {
    const [fa, fp] = ['a.json', 'field-notes.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fp, JSON.stringify(plain));
    const r = await call(['merge', fa, fp, '-', '--headings', '--level', '3'], JSON.stringify(b));
    assert.equal(r.status, 0, r.stderr);
    const doc = JSON.parse(r.stdout);
    assert.deepEqual(
      doc.blocks.map((x) => [x.type, x.level, x.content[0].value]),
      [
        ['heading', 3, 'Getting started'],
        ['paragraph', undefined, 'Read this first.'],
        ['heading', 3, 'field-notes'],
        ['paragraph', undefined, 'No title here.'],
        ['paragraph', undefined, 'Open it each morning.'],
      ],
    );
    assert.equal(doc.blocks[2].id, 'field-notes');
    assert.deepEqual(validate(doc), { ok: true });
  }));

test('merge --level outside 1 to 6, or without --headings, is a usage error', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify(a));
    fs.writeFileSync(fb, JSON.stringify(b));
    for (const args of [['--headings', '--level', '7'], ['--headings', '--level=0'], ['--level', '3']]) {
      const r = await call(['merge', fa, fb, ...args]);
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stdout, '');
    }
  }));
