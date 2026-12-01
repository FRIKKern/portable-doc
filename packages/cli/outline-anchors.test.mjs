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

const guide = {
  blocks: [
    { type: 'heading', level: 1, text: 'Guide', id: 'intro' },
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'paragraph', text: 'Run the installer.' },
    { type: 'heading', level: 2, text: 'Setup' },
  ],
};

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-outline-anchors-'));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(guide));
  return { dir, file: path.join(dir, 'guide.json') };
}

test('outline --anchors ends each heading line with its anchor: the id, else a slug, -2 for a repeat', async () => {
  const { dir, file } = folder();
  const r = await call(['outline', file, '--anchors']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ['h1 Guide  /blocks/0  id intro  #intro', '  h2 Setup  /blocks/1  #setup', '  h2 Setup  /blocks/3  #setup-2', ''].join('\n'));
  const plain = await call(['outline', file]);
  assert.doesNotMatch(plain.stdout, /#/);
  fs.rmSync(dir, { recursive: true });
});

test('outline --anchors --json gives each row its anchor; without --anchors rows have none', async () => {
  const { dir, file } = folder();
  const r = await call(['outline', file, '--anchors', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((h) => h.anchor), ['intro', 'setup', 'setup-2']);
  const plain = await call(['outline', file, '--json']);
  assert.equal('anchor' in JSON.parse(plain.stdout)[0], false);
  fs.rmSync(dir, { recursive: true });
});

test('outline --anchors --depth keeps the whole doc anchors', async () => {
  const { dir, file } = folder();
  const r = await call(['outline', file, '--anchors', '--depth', '1', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((h) => h.anchor), ['intro']);
  fs.rmSync(dir, { recursive: true });
});

test('outline <folder> --anchors lists the anchors under each file', async () => {
  const { dir, file } = folder();
  const r = await call(['outline', dir, '--anchors']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [`${file}:`, '  h1 Guide  /blocks/0  id intro  #intro', '    h2 Setup  /blocks/1  #setup', '    h2 Setup  /blocks/3  #setup-2', ''].join('\n'));
  const json = await call(['outline', dir, '--anchors', '--json']);
  assert.deepEqual(JSON.parse(json.stdout)[0].headings.map((h) => h.anchor), ['intro', 'setup', 'setup-2']);
  fs.rmSync(dir, { recursive: true });
});

test('outline --anchors --markdown is a usage error', async () => {
  const { dir, file } = folder();
  const r = await call(['outline', file, '--anchors', '--markdown']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--anchors or --markdown/);
  fs.rmSync(dir, { recursive: true });
});
