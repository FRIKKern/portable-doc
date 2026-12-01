import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-at-key-'));
const file = path.join(dir, 'guide.json');
fs.writeFileSync(file, JSON.stringify({
  blocks: [
    { type: 'heading', level: 1, text: 'Guide' },
    { type: 'section', blocks: [
      { type: 'heading', level: 2, text: 'Configure' },
      { type: 'callout', id: 'tip', slots: { body: [{ type: 'paragraph', text: 'Keep a copy of the settings.' }] } },
    ] },
  ],
}));

test('tree --at an id prints the same rows as --at its block path', async () => {
  const byId = await call(['tree', file, '--at', 'tip']);
  const byPath = await call(['tree', file, '--at', '/blocks/1/blocks/1']);
  assert.equal(byId.status, 0, byId.stderr);
  assert.equal(byPath.status, 0, byPath.stderr);
  assert.equal(byId.stdout, byPath.stdout);
  assert.match(byId.stdout, /^section {2}\/blocks\/1 {2}/);
  assert.match(byId.stdout, /\n {2}callout {2}\/blocks\/1\/blocks\/1 {2}id tip/);
});

test('tree --at a #anchor prints the same rows as --at the heading path', async () => {
  const byAnchor = await call(['tree', file, '--at', '#configure']);
  const byPath = await call(['tree', file, '--at', '/blocks/1/blocks/0']);
  assert.equal(byAnchor.status, 0, byAnchor.stderr);
  assert.equal(byAnchor.stdout, byPath.stdout);
  assert.match(byAnchor.stdout, /\n {2}heading {2}\/blocks\/1\/blocks\/0 {2}Configure\n$/);
});

test('tree --at a missed id or anchor exits 2 naming the nearest of its kind', async () => {
  const id = await call(['tree', file, '--at', 'tpi']);
  assert.equal(id.status, 2);
  assert.equal(id.stdout, '');
  assert.match(id.stderr, /no block with id tpi; the nearest is tip\n$/);
  const anchor = await call(['tree', file, '--at', '#confgure']);
  assert.equal(anchor.status, 2);
  assert.match(anchor.stderr, /no heading with anchor #confgure; the nearest is #configure\n$/);
});
