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

const para = (text) => ({ type: 'paragraph', text });
const guide = {
  blocks: [
    { type: 'heading', level: 1, text: 'Getting started' },
    { type: 'code', language: 'sh', value: 'npm install hidden-word' },
    para('Install the package first.'),
    { type: 'heading', level: 2, id: 'run', text: 'Run' },
    para('Then open a terminal and run it.'),
  ],
};
const graphemes = (s) => [...new Intl.Segmenter().segment(s)].length;

test('excerpt prints the first words without the code, cut by --words, --chars or --section', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excerpt-'));
  const fa = path.join(dir, 'a.json');
  const fb = path.join(dir, 'b.json');
  fs.writeFileSync(fa, JSON.stringify(guide));
  fs.writeFileSync(fb, JSON.stringify({ blocks: [{ type: 'code', value: 'only code' }] }));

  const all = await call(['excerpt', fa]);
  assert.equal(all.status, 0, all.stderr);
  assert.equal(all.stdout, 'Getting started Install the package first. Run Then open a terminal and run it.\n');
  assert.ok(!all.stdout.includes('hidden'), 'code is left out');

  const three = await call(['excerpt', fa, '--words', '3']);
  assert.equal(three.status, 0, three.stderr);
  assert.equal(three.stdout, 'Getting started Install…\n');

  const chars = await call(['excerpt', '--chars=20', fa]);
  assert.equal(chars.status, 0, chars.stderr);
  assert.equal(chars.stdout, 'Getting started…\n');
  assert.ok(graphemes(chars.stdout.trimEnd()) <= 20);

  const section = await call(['excerpt', fa, '--section', 'run']);
  assert.equal(section.status, 0, section.stderr);
  assert.equal(section.stdout, 'Then open a terminal and run it.\n');

  const empty = await call(['excerpt', fb]);
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(empty.stdout, '\n');

  const folder = await call(['excerpt', dir, '--words', '2']);
  assert.equal(folder.status, 0, folder.stderr);
  assert.equal(folder.stdout, `${fa}: Getting started…\n${fb}:\n`);

  const json = await call(['excerpt', fa, fb, '--words', '2', '--json']);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), [
    { file: fa, excerpt: 'Getting started…' },
    { file: fb, excerpt: '' },
  ]);
  fs.rmSync(dir, { recursive: true });
});

test('excerpt exits 2 for a length out of range, naming the flag', async () => {
  const doc = JSON.stringify(guide);
  for (const [args, words] of [
    [['--words', '0'], /--words must be a whole number from 1 to 500/],
    [['--words', '501'], /--words must be a whole number from 1 to 500/],
    [['--words', 'ten'], /--words must be a whole number from 1 to 500/],
    [['--chars', '19'], /--chars must be a whole number from 20 to 1000/],
  ]) {
    const r = await call(['excerpt', ...args], doc);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words);
    assert.equal(r.stdout, '');
  }
});
