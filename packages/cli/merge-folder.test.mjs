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

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-folder-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const words = (value) => [{ type: 'text', value }];
const doc = {
  title: 'Handbook',
  blocks: [
    { type: 'paragraph', content: words('Read this first.') },
    { type: 'heading', level: 2, content: words('Install it') },
    { type: 'paragraph', content: words('About installing.') },
    { type: 'heading', level: 2, content: words('Use it') },
    { type: 'paragraph', content: words('About using.') },
    { type: 'heading', level: 2, content: words('Fix it') },
    { type: 'paragraph', content: words('About fixing.') },
  ],
};

test('split --index then merge of the folder gives the blocks back in order, leaving out index.json with a stderr line', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'handbook.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    const parts = path.join(dir, 'parts');
    const s = await call(['split', file, '-o', parts, '--index']);
    assert.equal(s.status, 0, s.stderr);
    assert.ok(fs.existsSync(path.join(parts, 'index.json')));
    const out = path.join(dir, 'joined.json');
    const r = await call(['merge', parts, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    // Each later part's title (Handbook — Install it, ...) is named as left out too.
    const lines = r.stderr.split('\n').filter(Boolean);
    assert.equal(lines[0], `${path.join(parts, 'index.json')}: left out, the index split --index writes`);
    assert.deepEqual(lines.slice(1).map((l) => l.replace(/^.*: title /, '')), ['Handbook — Install it left out', 'Handbook — Use it left out', 'Handbook — Fix it left out']);
    const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepEqual(merged.blocks, doc.blocks);
    assert.equal(merged.title, 'Handbook');
  }));

test('merge --title Guide gives the merged doc that title in place of the first doc\'s', () =>
  inTmp(async (dir) => {
    const parts = path.join(dir, 'parts');
    const s = await call(['split', '-o', parts], JSON.stringify(doc));
    assert.equal(s.status, 0, s.stderr);
    const r = await call(['merge', parts, '--title', 'Guide']);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(r.stdout);
    assert.equal(merged.title, 'Guide');
    assert.deepEqual(merged.blocks, doc.blocks);
  }));

test('a folder and a file can be mixed: the folder\'s docs in name order, then the file', () =>
  inTmp(async (dir) => {
    const parts = path.join(dir, 'parts');
    fs.mkdirSync(parts);
    fs.writeFileSync(path.join(parts, '02-b.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content: words('b') }] }));
    fs.writeFileSync(path.join(parts, '01-a.json'), JSON.stringify({ title: 'A', blocks: [{ type: 'paragraph', content: words('a') }] }));
    const last = path.join(dir, 'c.json');
    fs.writeFileSync(last, JSON.stringify({ blocks: [{ type: 'paragraph', content: words('c') }] }));
    const r = await call(['merge', parts, last]);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(r.stdout);
    assert.equal(merged.title, 'A');
    assert.deepEqual(merged.blocks.map((b) => b.content[0].value), ['a', 'b', 'c']);
  }));

test('a folder with one doc is a usage error: exit 2, nothing written', () =>
  inTmp(async (dir) => {
    const parts = path.join(dir, 'parts');
    fs.mkdirSync(parts);
    fs.writeFileSync(path.join(parts, '01-a.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content: words('a') }] }));
    const out = path.join(dir, 'joined.json');
    const r = await call(['merge', parts, '-o', out]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /two or more docs/);
    assert.equal(r.stdout, '');
    assert.ok(!fs.existsSync(out));
  }));
