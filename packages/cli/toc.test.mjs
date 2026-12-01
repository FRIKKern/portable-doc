import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const guide = {
  blocks: [
    { type: 'heading', level: 1, text: 'Guide' },
    { type: 'paragraph', text: 'Read this first.' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'heading', level: 2, text: 'Use' },
  ],
};

async function withDoc(doc, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toc-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  try {
    await fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('a doc with no toc gets one after the first heading, its items anchored to the headings, and validates', () =>
  withDoc(guide, async (file) => {
    const r = await call(['toc', file]);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.blocks.length, 5);
    assert.equal(out.blocks[1].type, 'toc');
    const items = out.blocks[1].items;
    assert.deepEqual(
      items.filter((it) => it.level === 2),
      [
        { text: 'Install', level: 2, anchor: 'install' },
        { text: 'Use', level: 2, anchor: 'use' },
      ],
    );
    assert.deepEqual(items[0], { text: 'Guide', level: 1, anchor: 'guide' });
    assert.ok(validate(out).ok);
    // Printing leaves the file as it was.
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), guide);
  }));

test('renaming a heading makes --check exit 1, and --write brings the toc back in step', () =>
  withDoc(guide, async (file) => {
    const missing = await call(['toc', file, '--check']);
    assert.equal(missing.status, 1);
    assert.equal((await call(['toc', file, '--write'])).status, 0);
    assert.equal((await call(['toc', file, '--check'])).status, 0);

    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    doc.blocks[3].text = 'Setup';
    fs.writeFileSync(file, JSON.stringify(doc));
    const stale = await call(['toc', file, '--check']);
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /toc out of date at \/blocks\/1/);

    const wrote = await call(['toc', file, '--write']);
    assert.equal(wrote.status, 0, wrote.stderr);
    const fixed = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(fixed.blocks.filter((b) => b.type === 'toc').length, 1);
    assert.deepEqual(fixed.blocks[1].items[1], { text: 'Setup', level: 2, anchor: 'setup' });
    assert.ok(validate(fixed).ok);
    assert.equal((await call(['toc', file, '--check'])).status, 0);
  }));

test('--depth and --numbered set the block fields; a heading id is its anchor', () =>
  withDoc({ blocks: [{ type: 'heading', level: 1, id: 'top', text: 'Guide' }] }, async (file) => {
    const r = await call(['toc', file, '--depth', '1', '--numbered']);
    assert.equal(r.status, 0, r.stderr);
    const block = JSON.parse(r.stdout).blocks[1];
    assert.equal(block.depth, 1);
    assert.equal(block.numbered, true);
    assert.deepEqual(block.items, [{ text: 'Guide', level: 1, anchor: 'top' }]);
    assert.equal((await call(['toc', file, '--depth', '9'])).status, 2);
  }));
