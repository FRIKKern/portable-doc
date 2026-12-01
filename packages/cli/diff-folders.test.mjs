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

const doc = (text) => ({ blocks: [{ type: 'heading', id: 'h', level: 1, text: 'Harbour' }, { type: 'paragraph', id: 'p', text }] });

function folder(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-folders-'));
  for (const [rel, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return dir;
}

test('diff of two folders lists docs added, removed and changed by relative path, with their counts', async () => {
  const old = folder({ 'a.json': doc('Boats leave at noon.'), 'b.json': doc('Same.'), 'c.json': doc('Gone.') });
  const neu = folder({ 'a.json': doc('Boats leave at one.'), 'b.json': doc('Same.'), 'd/e.json': doc('New.') });

  const text = await call(['diff', old, neu]);
  assert.equal(text.status, 1, text.stderr);
  assert.equal(text.stdout, '~ a.json  1 changed\n- c.json\n+ d/e.json\n1 added, 1 removed, 1 changed, 1 the same\n');
  assert.doesNotMatch(text.stdout, /b\.json/);

  const json = await call(['diff', '--json', old, neu]);
  assert.equal(json.status, 1, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), {
    added: ['d/e.json'],
    removed: ['c.json'],
    changed: [{ path: 'a.json', summary: { added: 0, removed: 0, moved: 0, changed: 1, doc: false } }],
  });

  const md = await call(['diff', '--markdown', old, neu]);
  assert.equal(md.status, 1, md.stderr);
  assert.match(md.stdout, /\n\n- \*\*changed\*\* a\\\.json: 1 changed\n- \*\*removed\*\* c\\\.json\n- \*\*added\*\* d\\\/e\\\.json\n$/);

  for (const dir of [old, neu]) fs.rmSync(dir, { recursive: true });
});

test('diff of two folders with the same docs exits 0; a folder and a file, or --text, exits 2', async () => {
  const old = folder({ 'a.json': doc('Same.'), 'n/b.json': doc('Also.') });
  const neu = folder({ 'a.json': JSON.stringify(doc('Same.'), null, 2), 'n/b.json': doc('Also.') });

  const same = await call(['diff', old, neu]);
  assert.deepEqual([same.status, same.stdout, same.stderr], [0, '0 added, 0 removed, 0 changed, 2 the same\n', '']);

  const mixed = await call(['diff', old, path.join(neu, 'a.json')]);
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /give two folders or two files, not a folder and a file/);

  const textFlag = await call(['diff', '--text', old, neu]);
  assert.equal(textFlag.status, 2);
  assert.match(textFlag.stderr, /--text cannot go with folders/);

  for (const dir of [old, neu]) fs.rmSync(dir, { recursive: true });
});

test('diff of two folders names a doc that cannot be loaded, still compares the rest and exits 2', async () => {
  const old = folder({ 'a.json': doc('Before.'), 'bad.json': doc('Fine.') });
  const neu = folder({ 'a.json': doc('After.'), 'bad.json': '{ not json' });

  const r = await call(['diff', old, neu]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /bad\.json: /);
  assert.equal(r.stdout, '~ a.json  1 changed\n0 added, 0 removed, 1 changed, 0 the same\n');

  for (const dir of [old, neu]) fs.rmSync(dir, { recursive: true });
});
