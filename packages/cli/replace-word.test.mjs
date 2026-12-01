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

const doc = (text) => ({ blocks: [{ type: 'paragraph', id: 'cat', content: [{ type: 'text', value: text }] }] });
const value = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks[0].content[0].value;

test('replace --word changes only whole words, whatever their case, and --write rewrites them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-word-'));
  try {
    const file = path.join(dir, 'a.json');
    fs.writeFileSync(file, JSON.stringify(doc('cat catalog concat Cat')));

    const dry = await call(['replace', 'cat', 'dog', dir, '--word', '--ignore-case']);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(
      dry.stdout,
      `${file}: /blocks/0: cat catalog concat Cat -> dog catalog concat Cat\n` + `${file}: /blocks/0: cat catalog concat Cat -> cat catalog concat dog\n`,
    );

    const write = await call(['replace', 'cat', 'dog', dir, '--word', '--ignore-case', '--write']);
    assert.equal(write.status, 0, write.stderr);
    assert.equal(write.stdout, `${file}: replaced 2\n`);
    assert.equal(value(file), 'dog catalog concat dog');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).blocks[0].id, 'cat');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('replace --word counts letters of any script as word characters', async () => {
  const r = await call(['replace', 'cat', 'dog', '--word'], JSON.stringify(doc('écat catñ cat_x 1cat')));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'no text holds cat\n');
});

test('replace without --word still changes cat inside longer words', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-word-'));
  try {
    const file = path.join(dir, 'a.json');
    fs.writeFileSync(file, JSON.stringify(doc('cat catalog concat Cat')));
    const write = await call(['replace', 'cat', 'dog', file, '--ignore-case', '--write']);
    assert.equal(write.status, 0, write.stderr);
    assert.equal(write.stdout, `${file}: replaced 4\n`);
    assert.equal(value(file), 'dog dogalog condog dog');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
