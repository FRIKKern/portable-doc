// links --check --json prints the missing addresses as one object, each with its file, block path and suggestion.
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

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

test('links --check --json lists each missing address with file, path and near; exit 1', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-check-json-'));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [heading('Install'), linked('#instal'), linked('./gone.json'), linked('https://example.com')] }));
  const r = await call(['links', '--check', file, '--json']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), {
    missing: [
      { file, href: '#instal', path: '/blocks/1', near: '#install' },
      { file, href: './gone.json', path: '/blocks/2', near: null },
    ],
    checked: 2,
    skipped: 1,
  });
  fs.rmSync(dir, { recursive: true });
});

test('links --check --json: a clean doc prints missing [] and exits 0; bad JSON adds errors and exits 2', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-check-json-'));
  const clean = path.join(dir, 'clean.json');
  fs.writeFileSync(clean, JSON.stringify({ blocks: [heading('Install'), linked('#install')] }));
  const ok = await call(['links', '--check', '--json', clean]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { missing: [], checked: 1, skipped: 0 });
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{ not json');
  const r = await call(['links', '--check', '--json', dir]);
  assert.equal(r.status, 2);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.missing, []);
  assert.equal(out.errors.length, 1);
  assert.equal(out.errors[0].file, bad);
  assert.equal(typeof out.errors[0].message, 'string');
  fs.rmSync(dir, { recursive: true });
});
