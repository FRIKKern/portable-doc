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
    { type: 'paragraph', text: 'Harbour harbour harbor' },
    { type: 'callout', slots: { body: [{ type: 'paragraph', text: 'Café' }] } },
  ],
};

test('words lists each distinct word with its count and first place, and --not-in only the missing ones', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-'));
  const file = path.join(dir, 'harbour.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const list = path.join(dir, 'words.txt');
  fs.writeFileSync(list, '# project words\nharbour\n\nCAFÉ\n');

  const all = await call(['words', dir]);
  assert.equal(all.status, 0, all.stderr);
  assert.equal(all.stdout, `2  harbour  ${file}:/blocks/0\n1  café  ${file}:/blocks/1/slots/body/0\n1  harbor  ${file}:/blocks/0\n`);

  const missing = await call(['words', dir, '--not-in', list]);
  assert.equal(missing.status, 1, missing.stderr);
  assert.equal(missing.stdout, `1  harbor  ${file}:/blocks/0\n`);

  const min = await call(['words', '--min', '2', dir]);
  assert.equal(min.status, 0, min.stderr);
  assert.equal(min.stdout, `2  harbour  ${file}:/blocks/0\n`);

  const json = await call(['words', '--json', dir]);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), [
    { word: 'harbour', count: 2, places: [{ file, path: '/blocks/0' }] },
    { word: 'café', count: 1, places: [{ file, path: '/blocks/1/slots/body/0' }] },
    { word: 'harbor', count: 1, places: [{ file, path: '/blocks/0' }] },
  ]);
  fs.rmSync(dir, { recursive: true });
});

test('words keeps inner apostrophes and hyphens, and --min needs a whole number', async () => {
  const input = JSON.stringify([{ type: 'paragraph', text: "Don't stop the ferry-boat" }]);
  const r = await call(['words', '--json'], input);
  assert.deepEqual(JSON.parse(r.stdout).map((w) => w.word), ["don't", 'ferry-boat', 'stop', 'the']);

  const bad = await call(['words', '--min', '0'], input);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--min takes a whole number/);
});
