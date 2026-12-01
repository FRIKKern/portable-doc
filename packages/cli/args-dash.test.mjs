import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '[]', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

function docFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'args-dash-'));
  const file = path.join(dir, 'f.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Tide -1 m, then -foo at noon.' }] }));
  return { dir, file };
}

test('a value that starts with - gets the --flag=value hint, and --flag=-value runs', async () => {
  const { file } = docFile();
  const hinted = await call(['find', '--regex', '-1', file]);
  assert.equal(hinted.status, 2);
  assert.match(hinted.stderr, /^portable-doc find: --regex needs a value; for a value that starts with -, write --regex=-1\n/);
  const given = await call(['find', '--regex=-1', file]);
  assert.equal(given.status, 0, given.stderr);
  assert.match(given.stdout, /Tide -1 m/);
});

test('a word that starts with - gets the -- hint, and -- lets it through', async () => {
  const { file } = docFile();
  const hinted = await call(['replace', '-foo', 'bar', file]);
  assert.equal(hinted.status, 2);
  assert.match(hinted.stderr, /^portable-doc replace: unknown option -foo; to give it as a word or file, put -- before it\n/);
  const given = await call(['replace', '--', '-foo', 'bar', file]);
  // A dry run that finds the words exits 1, as it would change the file.
  assert.equal(given.status, 1, given.stderr);
  assert.match(given.stdout, /-foo.* -> .*bar/);
  // A near flag still wins over the -- hint.
  const near = await call(['validate', '-json', file]);
  assert.match(near.stderr, /unknown option -json\nDid you mean --json\?\n/);
});

test('-o=file is read as -o file', async () => {
  const { dir, file } = docFile();
  const out = path.join(dir, 'out.md');
  const r = await call(['render', file, `-o=${out}`]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(out, 'utf8'), (await call(['render', file])).stdout);
});

test('a boolean short flag given a value stays a usage error', async () => {
  const { file } = docFile();
  const r = await call(['validate', '-h=1', file]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^portable-doc validate: -h takes no value\n/);
});
