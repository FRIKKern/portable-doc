// merge names each title, key and meta key of a later input that the merged doc does not keep.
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

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-dropped-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

/** a.json and b.json written to `dir`: their paths. */
function write(dir, a, b) {
  const files = ['a.json', 'b.json'].map((n) => path.join(dir, n));
  fs.writeFileSync(files[0], JSON.stringify({ ...a, blocks: [para('one')] }));
  fs.writeFileSync(files[1], JSON.stringify({ ...b, blocks: [para('two')] }));
  return files;
}

test('merge names b\'s meta.lang, meta.draft and title on stderr, and the doc keeps a\'s', () =>
  inTmp(async (dir) => {
    const [fa, fb] = write(dir, { title: 'A', meta: { lang: 'en' } }, { title: 'B', meta: { lang: 'nb', draft: true } });
    const out = path.join(dir, 'all.json');
    const r = await call(['merge', fa, fb, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, `${fb}: title B left out\n${fb}: meta.lang nb left out; the merged doc keeps en\n${fb}: meta.draft true left out; the merged doc has none\n`);
    const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(merged.title, 'A');
    assert.deepEqual(merged.meta, { lang: 'en' });
  }));

test('with --headings b\'s title is its heading, so only the meta keys are named', () =>
  inTmp(async (dir) => {
    const [fa, fb] = write(dir, { title: 'A', meta: { lang: 'en' } }, { title: 'B', meta: { lang: 'nb', draft: true } });
    const r = await call(['merge', fa, fb, '--headings']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, `${fb}: meta.lang nb left out; the merged doc keeps en\n${fb}: meta.draft true left out; the merged doc has none\n`);
  }));

test('two docs with the same title and meta, keys in another order, print nothing', () =>
  inTmp(async (dir) => {
    const [fa, fb] = write(dir, { title: 'A', meta: { lang: 'en', tags: ['x'] } }, { meta: { tags: ['x'], lang: 'en' }, title: 'A' });
    const r = await call(['merge', fa, fb]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
  }));
