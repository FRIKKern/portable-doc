// The reading commands take Markdown notes as they are: a .md file, or one in a folder, is
// imported as import does and named by its .md path; a command that rewrites refuses one.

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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-markdown-inputs-'));
const a = path.join(dir, 'a.md');
const b = path.join(dir, 'b.md');
const c = path.join(dir, 'c.json');
fs.writeFileSync(a, '---\ntitle: Kettle notes\n---\n\n# Kettle\n\nBoil the water.\n\n### Too deep\n\nSee [the guide](https://example.com/guide).\n');
fs.writeFileSync(b, '# Tea\n\nSteep the leaves.\n');
fs.writeFileSync(c, JSON.stringify({ blocks: [{ type: 'paragraph', text: 'A doc beside the notes.' }] }));

test('stats of a folder counts its .md notes beside its .json doc, each named by its file', async () => {
  const r = await call(['stats', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).docs.map((d) => d.file), [a, b, c]);
});

test('find hits a block in a note, named by its .md file and the imported block path', async () => {
  const r = await call(['find', 'water', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].file, a);
  assert.match(rows[0].path, /^\/blocks\/\d+$/);
});

test('outline of a note lists its headings', async () => {
  const r = await call(['outline', a, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((h) => h.text), ['Kettle', 'Too deep']);
});

test('lint flags a heading jump in a note', async () => {
  const r = await call(['lint', a, '--json', '--no-config']);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(JSON.parse(r.stdout).some((p) => p.rule === 'heading-jump'), r.stdout);
});

test('links lists the links of a note', async () => {
  const r = await call(['links', a, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((l) => l.href), ['https://example.com/guide']);
});

test('lint --fix on a .md file is a usage error naming import, and the note is left as it was', async () => {
  const before = fs.readFileSync(a, 'utf8');
  const r = await call(['lint', '--fix', '--write', a]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cannot rewrite the Markdown note .*run portable-doc import/);
  assert.equal(fs.readFileSync(a, 'utf8'), before);
});
