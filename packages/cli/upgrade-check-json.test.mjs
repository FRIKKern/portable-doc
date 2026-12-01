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

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-check-json-'));
  const old = path.join(dir, 'old.json');
  const current = path.join(dir, 'current.json');
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(old, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Harbour notes' }, { type: 'code', code: 'echo moor' }] }));
  fs.writeFileSync(current, '{"blocks":[{"type":"code","value":"echo moor"}]}');
  fs.writeFileSync(bad, '{"blocks": [');
  return { dir, old, current, bad };
}

const changes = [
  { path: '/blocks/0', from: ['text'], to: ['content'] },
  { path: '/blocks/1', from: ['code'], to: ['value'] },
];

test('upgrade --check --json prints one files row with its changes and an errors row for bad JSON, exiting 2', async () => {
  const { dir, old, bad } = folder();
  const oldText = fs.readFileSync(old, 'utf8');
  const r = await call(['upgrade', '--check', dir, '--json']);
  assert.equal(r.status, 2, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, false);
  assert.deepEqual(out.files, [{ file: old, changes }]);
  assert.equal(out.errors.length, 1);
  assert.equal(out.errors[0].file, bad);
  assert.equal(typeof out.errors[0].message, 'string');
  assert.ok(out.errors[0].message.length > 0);
  assert.equal(fs.readFileSync(old, 'utf8'), oldText);
});

test('upgrade --check --json without the bad file exits 1, and 0 with no old names', async () => {
  const { old, current } = folder();
  const some = await call(['upgrade', '--check', old, current, '--json']);
  assert.equal(some.status, 1, some.stderr);
  assert.deepEqual(JSON.parse(some.stdout), { ok: false, files: [{ file: old, changes }], errors: [] });

  const none = await call(['upgrade', '--check', current, '--json']);
  assert.equal(none.status, 0, none.stderr);
  assert.deepEqual(JSON.parse(none.stdout), { ok: true, files: [], errors: [] });
});

test('upgrade --write --json rewrites the file and lists its changes and dropped values', async () => {
  const { old, current } = folder();
  const r = await call(['upgrade', old, current, '--write', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.deepEqual(JSON.parse(r.stdout), { ok: true, files: [{ file: old, changes, dropped: [] }], errors: [] });
  assert.deepEqual(JSON.parse(fs.readFileSync(old, 'utf8')).blocks[1], { type: 'code', value: 'echo moor' });
});

test('upgrade --check --json still refuses -o', async () => {
  const { old } = folder();
  const r = await call(['upgrade', '--check', old, '--json', '-o', path.join(os.tmpdir(), 'pd-never.json')]);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('take no -o'), r.stderr);
});
