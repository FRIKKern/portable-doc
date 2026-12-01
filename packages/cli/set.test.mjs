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
  blocks: [
    { type: 'heading', id: 'setup', level: 2, text: 'Setup' },
    { type: 'paragraph', id: 'tide', text: 'The tide turns at noon.' },
  ],
};

function withFile(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'set-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  return fn(file).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('set level=3 on /blocks/0 prints the doc with that heading at level 3', async () => {
  const r = await call(['set', '-', '/blocks/0', 'level=3'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.blocks[0].level, 3);
  assert.deepEqual(out.blocks[1], doc.blocks[1]);
});

test('set by id with --write rewrites the file, laid out as format lays it out', () =>
  withFile(async (file) => {
    const r = await call(['set', file, 'tide', 'text=New words', '--write']);
    assert.equal(r.status, 0, r.stderr);
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    assert.equal(JSON.parse(text).blocks[1].text, 'New words');
    assert.equal(JSON.parse(text).blocks[0].level, 2);
  }));

test('an edit that breaks validation exits 1 with the errors and leaves the file as it was', () =>
  withFile(async (file) => {
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['set', file, '/blocks/0', 'level=9', '--write']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /value_not_allowed at \/blocks\/0\/level/);
    assert.match(r.stderr, /not changed, the doc would not validate\n$/);
    assert.equal(r.stdout, '');
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }));

test('an unknown id exits 1 naming the nearest; removing id is a usage error', async () => {
  const miss = await call(['set', '-', 'tid', 'text=x'], JSON.stringify(doc));
  assert.equal(miss.status, 1);
  assert.match(miss.stderr, /no block with id tid\nDid you mean tide\?\n$/);
  const id = await call(['set', '-', 'tide', 'id='], JSON.stringify(doc));
  assert.equal(id.status, 2);
  assert.match(id.stderr, /^portable-doc set: id cannot be removed\n/);
});
