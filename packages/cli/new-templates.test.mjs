import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const firstHeading = (doc) => doc.blocks.find((b) => b.type === 'heading').content.map((n) => n.value).join('');

test('new --template list names guide, changelog and meeting, and each writes a doc validate passes', async () => {
  const listed = await call(['new', '--template', 'list']);
  assert.equal(listed.status, 0, listed.stderr);
  const names = listed.stdout.trimEnd().split('\n').map((line) => line.split(/\s+/)[0]);
  assert.deepEqual(names, ['guide', 'changelog', 'meeting']);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-templates-'));
  try {
    for (const name of names) {
      const file = path.join(dir, `${name}.json`);
      const made = await call(['new', file, '--template', name]);
      assert.deepEqual([made.status, made.stdout, made.stderr], [0, '', ''], name);
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.deepEqual(validate(doc), { ok: true }, name);
      assert.equal(doc.title, 'Untitled', name);
      const valid = await call(['validate', file]);
      assert.equal(valid.status, 0, valid.stdout + valid.stderr);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('new --template meeting --title Weekly titles the doc and its first heading, and has a checklist of actions', async () => {
  const r = await call(['new', '--template', 'meeting', '--title', 'Weekly']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Weekly');
  assert.equal(doc.blocks[0].type, 'heading');
  assert.equal(firstHeading(doc), 'Weekly');
  assert.ok(doc.blocks.some((b) => b.type === 'list' && b.task === true), 'actions are a checklist');
});

test('new --template with an unknown name exits 2 suggesting the closest', async () => {
  const r = await call(['new', '--template', 'guid']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /unknown template "?guid"?\nDid you mean guide\?/);
});
