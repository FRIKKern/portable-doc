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

const notes = {
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: 'Tides', marks: [{ type: 'link', href: './tides.json' }] }] },
    { type: 'callout', title: 'Noon', slots: { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'At noon', marks: [{ type: 'link', href: './tides.json#noon' }] }] }] } },
  ],
};
const map = { blocks: [{ type: 'image', src: './tides.json', alt: 'A tide chart' }] };

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-json-'));
  const [a, b] = [path.join(dir, 'a.json'), path.join(dir, 'b.json')];
  fs.writeFileSync(a, JSON.stringify(notes));
  fs.writeFileSync(b, JSON.stringify(map));
  // The new address is there, #noon too, so relink has nothing to warn about.
  fs.mkdirSync(path.join(dir, 'harbour'));
  fs.writeFileSync(path.join(dir, 'harbour', 'tides.json'), JSON.stringify({ blocks: [{ type: 'paragraph', id: 'noon', content: [] }] }));
  return { dir, a, b };
}

test('relink --json lists each place with file, block path, old and new, and exits 1', async () => {
  const { dir, a, b } = folder();
  try {
    const r = await call(['relink', './tides.json', './harbour/tides.json', dir, '--json']);
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [
      { file: a, path: '/blocks/0', from: './tides.json', to: './harbour/tides.json' },
      { file: a, path: '/blocks/1/slots/body/0', from: './tides.json#noon', to: './harbour/tides.json#noon' },
      { file: b, path: '/blocks/0', from: './tides.json', to: './harbour/tides.json' },
    ]);
    assert.deepEqual(JSON.parse(fs.readFileSync(a, 'utf8')), notes);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --write --json lists each file it rewrote and exits 0', async () => {
  const { dir, a, b } = folder();
  try {
    const r = await call(['relink', './tides.json', './harbour/tides.json', dir, '--write', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [
      { file: a, relinked: 2 },
      { file: b, relinked: 1 },
    ]);
    assert.equal(JSON.parse(fs.readFileSync(b, 'utf8')).blocks[0].src, './harbour/tides.json');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --prefix --json lists the moved places', async () => {
  const { dir, a, b } = folder();
  try {
    const r = await call(['relink', '--prefix', './', './harbour/', dir, '--json']);
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [
      { file: a, path: '/blocks/0', from: './tides.json', to: './harbour/tides.json' },
      { file: a, path: '/blocks/1/slots/body/0', from: './tides.json#noon', to: './harbour/tides.json#noon' },
      { file: b, path: '/blocks/0', from: './tides.json', to: './harbour/tides.json' },
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --json puts a file with bad JSON under errors and exits 2', async () => {
  const { dir, a, b } = folder();
  const bad = path.join(dir, 'c.json');
  fs.writeFileSync(bad, '{ "blocks": [');
  try {
    const r = await call(['relink', './tides.json', './harbour/tides.json', dir, '--json']);
    assert.equal(r.status, 2);
    const rows = JSON.parse(r.stdout);
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.slice(0, 3).map((row) => row.file), [a, a, b]);
    const last = rows[3];
    assert.equal(last.errors.length, 1);
    assert.equal(last.errors[0].file, bad);
    assert.equal(typeof last.errors[0].message, 'string');
    assert.ok(last.errors[0].message.length > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
