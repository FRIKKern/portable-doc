// SPDX-License-Identifier: Apache-2.0
// lint refuses a file that is not a doc with exit 2, as lint --fix does, so a folder walk
// does not count a stray .json as clean; --json prints a row for a file that failed, one file too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-not-doc-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = path.join(tmp, 'docs');
fs.mkdirSync(dir);
const pkg = path.join(dir, 'package.json');
fs.writeFileSync(pkg, JSON.stringify({ name: 'pkg' }));
fs.writeFileSync(path.join(dir, 'clean.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Boats leave at noon.' }] }] }));
const bad = path.join(tmp, 'bad.json');
fs.writeFileSync(bad, '{"blocks": [');

test('lint on a file that is not a doc exits 2 and names it', async () => {
  const r = await call(['lint', pkg]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `${pkg}: not a doc: a blocks array or { "blocks": [...] }\n`);
});

test('lint --json on a file that is not a doc prints one error row', async () => {
  const r = await call(['lint', '--json', pkg]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.equal(rows.length, 1, r.stdout);
  assert.equal(rows[0].file, pkg);
  assert.equal(rows[0].error.kind, 'doc');
  assert.match(rows[0].error.message, /not a doc/);
});

test('lint on a folder holding a non-doc and a clean doc exits 2 and names the non-doc', async () => {
  const r = await call(['lint', dir]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /package\.json: not a doc/);
  assert.doesNotMatch(r.stderr, /clean\.json/);
});

test('lint --json on one bad-JSON file prints a row with kind json', async () => {
  const r = await call(['lint', '--json', bad]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.equal(rows.length, 1, r.stdout);
  assert.equal(rows[0].file, bad);
  assert.equal(rows[0].error.kind, 'json');
  assert.equal(typeof rows[0].error.message, 'string');
});
