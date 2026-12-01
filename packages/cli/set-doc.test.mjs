import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = {
  title: 'Guide',
  meta: { lang: 'en' },
  blocks: [{ type: 'paragraph', id: 'tide', text: 'The tide turns at noon.' }],
};

function withFile(content, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'set-doc-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(content));
  return fn(file).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('set --doc title=X meta.lang=nb prints the doc with both, blocks untouched', () =>
  withFile(doc, async (file) => {
    const r = await call(['set', '--doc', file, 'title=Install guide', 'meta.lang=nb']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.title, 'Install guide');
    assert.equal(out.meta.lang, 'nb');
    assert.deepEqual(out.blocks, doc.blocks);
  }));

test('set --doc meta.tags=["a"] sets a list, making meta when it is missing', async () => {
  const r = await call(['set', '--doc', '-', 'meta.tags=["a"]'], JSON.stringify({ blocks: doc.blocks }));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).meta, { tags: ['a'] });
});

test('set --doc meta.lang= removes the key', async () => {
  const r = await call(['set', '--doc', '-', 'meta.lang='], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(Object.hasOwn(JSON.parse(r.stdout).meta, 'lang'), false);
});

test('set --doc blocks=[] exits 2 and writes nothing', () =>
  withFile(doc, async (file) => {
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['set', '--doc', file, 'blocks=[]', '--write']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /cannot set blocks/);
    assert.equal(r.stdout, '');
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }));

test('set --doc on a bare blocks array exits 2 naming it', async () => {
  const r = await call(['set', '--doc', '-', 'title=X'], JSON.stringify(doc.blocks));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /a bare blocks array has no title or meta/);
  assert.equal(r.stdout, '');
});

test('set --doc --write rewrites the file, laid out as format lays it out', () =>
  withFile(doc, async (file) => {
    const r = await call(['set', '--doc', file, 'meta.lang=nb', '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /: set the doc\n$/);
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    assert.equal(JSON.parse(text).meta.lang, 'nb');
    assert.equal(JSON.parse(text).title, 'Guide');
  }));
