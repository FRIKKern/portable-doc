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

// Long enough that each change shows 30 characters around it, cut with …
const long = 'Acme ships boats from the harbour every morning, Acme says.';
const notes = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: long }] }] };
const rules = {
  blocks: [
    {
      type: 'callout',
      title: 'Acme rules',
      slots: { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Ask ' }, { type: 'text', value: 'Ac', marks: ['bold'] }, { type: 'text', value: 'me first.' }] }] },
    },
  ],
};

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-json-'));
  const [a, b] = [path.join(dir, 'a.json'), path.join(dir, 'b.json')];
  fs.writeFileSync(a, JSON.stringify(notes));
  fs.writeFileSync(b, JSON.stringify(rules));
  return { dir, a, b };
}

test('replace --json lists each change with file, block path, before and after, then the split count, and exits 1', async () => {
  const { dir, a, b } = folder();
  try {
    const r = await call(['replace', 'Acme', 'Northwind', dir, '--json']);
    assert.equal(r.status, 1, r.stderr);
    const rows = JSON.parse(r.stdout);
    assert.deepEqual(rows, [
      { file: a, path: '/blocks/0', before: 'Acme ships boats from the harbour …', after: 'Northwind ships boats from the harbour …' },
      { file: a, path: '/blocks/0', before: '…om the harbour every morning, Acme says.', after: '…om the harbour every morning, Northwind says.' },
      { file: b, path: '/blocks/0', before: 'Acme rules', after: 'Northwind rules' },
      { split: 1 },
    ]);
    // The text lines show the same words around each change.
    const text = await call(['replace', 'Acme', 'Northwind', dir]);
    const lines = rows.filter((row) => row.file).map((row) => `${row.file}: ${row.path}: ${row.before} -> ${row.after}`);
    assert.deepEqual(text.stdout.split('\n').slice(0, 3), lines);
    assert.deepEqual(JSON.parse(fs.readFileSync(a, 'utf8')), notes);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('replace --write --json lists each file it rewrote and exits 0', async () => {
  const { dir, a, b } = folder();
  try {
    const r = await call(['replace', 'Acme', 'Northwind', dir, '--write', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [{ file: a, replaced: 2 }, { file: b, replaced: 1 }, { split: 1 }]);
    assert.equal(JSON.parse(fs.readFileSync(a, 'utf8')).blocks[0].content[0].value, long.replaceAll('Acme', 'Northwind'));
    assert.equal(JSON.parse(fs.readFileSync(b, 'utf8')).blocks[0].title, 'Northwind rules');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('replace --json puts a file with bad JSON under errors, keeps stderr empty, and exits 2', async () => {
  const { dir, a, b } = folder();
  const bad = path.join(dir, 'c.json');
  fs.writeFileSync(bad, '{ "blocks": [');
  try {
    const r = await call(['replace', 'Acme', 'Northwind', dir, '--json']);
    assert.equal(r.status, 2);
    assert.equal(r.stderr, '');
    const rows = JSON.parse(r.stdout);
    assert.deepEqual(rows.slice(0, 3).map((row) => row.file), [a, a, b]);
    assert.deepEqual(rows[3], { split: 1 });
    const last = rows[4];
    assert.equal(rows.length, 5);
    assert.equal(last.errors.length, 1);
    assert.equal(last.errors[0].file, bad);
    assert.equal(typeof last.errors[0].message, 'string');
    assert.ok(last.errors[0].message.length > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
