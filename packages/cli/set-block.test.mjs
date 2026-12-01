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
    { type: 'paragraph', id: 'intro', text: 'The tide turns at noon.' },
  ],
};
const callout = { type: 'callout', tone: 'info', title: 'Note', text: 'Mind the tide.' };

async function withFiles(block, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'set-block-'));
  const file = path.join(dir, 'doc.json');
  const blockFile = path.join(dir, 'block.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  fs.writeFileSync(blockFile, JSON.stringify(block));
  try {
    await fn(file, blockFile);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('--block from a file replaces /blocks/1 with the callout, keeping the id intro', () =>
  withFiles(callout, async (file, blockFile) => {
    const r = await call(['set', file, '/blocks/1', '--block', blockFile]);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.blocks[1], { type: 'callout', id: 'intro', tone: 'info', title: 'Note', text: 'Mind the tide.' });
    assert.deepEqual(out.blocks[0], doc.blocks[0]);
  }));

test('--block - reads the block from stdin and --write rewrites the file', () =>
  withFiles(callout, async (file) => {
    const r = await call(['set', file, 'intro', '--block', '-', '--write'], JSON.stringify({ ...callout, id: 'note' }));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /: replaced \/blocks\/1\n$/);
    const out = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.blocks[1].type, 'callout');
    assert.equal(out.blocks[1].id, 'note');
  }));

test('a block that fails validation exits 1 and --write leaves the file unchanged', () =>
  withFiles({ type: 'heading', level: 9, text: 'Too deep' }, async (file, blockFile) => {
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['set', file, '/blocks/1', '--block', blockFile, '--write']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /value_not_allowed at \/blocks\/1\/level/);
    assert.match(r.stderr, /not changed, the doc would not validate\n$/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }));

test('a new id that clashes with another block exits 1', () =>
  withFiles({ ...callout, id: 'setup' }, async (file, blockFile) => {
    const r = await call(['set', file, '/blocks/1', '--block', blockFile]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /duplicate_block_id/);
  }));

test('--block with key=value or --type is a usage error', () =>
  withFiles(callout, async (file, blockFile) => {
    const pairs = await call(['set', file, '/blocks/1', 'level=2', '--block', blockFile]);
    assert.equal(pairs.status, 2);
    assert.match(pairs.stderr, /--block replaces the whole block/);
    const typed = await call(['set', '--type', 'paragraph', file, '--block', blockFile]);
    assert.equal(typed.status, 2);
  }));
