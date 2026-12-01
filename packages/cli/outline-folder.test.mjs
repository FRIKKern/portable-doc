import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** A temp folder holding `docs`, a map from file name to its doc. */
function folder(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-outline-folder-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}

const docs = {
  'a.json': { title: 'A title', blocks: [{ type: 'heading', level: 1, text: 'Install' }, { type: 'h2', text: 'On a Mac' }] },
  'b.json': [{ type: 'heading', level: 2, text: 'Usage' }],
};

test('outline <folder> lists each doc under its name with its headings indented beneath', async () => {
  const dir = folder(docs);
  const r = await call(['outline', dir]);
  assert.equal(r.status, 0, r.stderr);
  const a = path.join(dir, 'a.json');
  const b = path.join(dir, 'b.json');
  assert.equal(r.stdout, [`${a}:`, '  h1 Install  /blocks/0', '    h2 On a Mac  /blocks/1', `${b}:`, '    h2 Usage  /blocks/0', ''].join('\n'));
});

test('outline <folder> --markdown prints one contents list linking each page and its headings', async () => {
  const r = await call(['outline', folder(docs), '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ['- [A title](a.html)', '  - [Install](a.html#install)', '    - [On a Mac](a.html#on-a-mac)', '- [b](b.html)', '  - [Usage](b.html#usage)', ''].join('\n'));
});

test('outline <folder> --json gives one { file, headings } entry per doc', async () => {
  const dir = folder(docs);
  const r = await call(['outline', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const list = JSON.parse(r.stdout);
  assert.deepEqual(list.map((d) => d.file), [path.join(dir, 'a.json'), path.join(dir, 'b.json')]);
  assert.deepEqual(list[0].headings.map((h) => h.text), ['Install', 'On a Mac']);
});

test('outline of a folder with no .json file exits 2, as links does', async () => {
  const dir = folder({ 'notes.txt': 'no doc here' });
  const r = await call(['outline', dir]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no \.json file in/);
  assert.equal((await call(['links', dir])).status, 2);
});
