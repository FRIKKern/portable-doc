// SPDX-License-Identifier: Apache-2.0
// check --json lists a file it cannot read or parse as a row, check read, so a script
// reading stdout sees why it exited 2; without --json that file stays a stderr line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-json-read-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
fs.writeFileSync(path.join(tmp, 'a-clean.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Boats leave at noon.' }] }] }));
fs.writeFileSync(path.join(tmp, 'b-cut.json'), '{"blocks": [');
const cut = path.join(tmp, 'b-cut.json');

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('check --json lists a bad-JSON file as a read row with line and column, stderr empty, exit 2', async () => {
  const r = await call(['check', '--json', tmp]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  const rows = JSON.parse(r.stdout);
  assert.equal(rows.length, 1, r.stdout);
  assert.deepEqual(rows[0], { file: cut, check: 'read', rule: 'json', path: '', message: 'bad JSON at line 1, column 13: the text ends too early', line: 1, column: 13 });
});

test('check --json lists a file it cannot read as a read row, rule read', async () => {
  const gone = path.join(tmp, 'gone.json');
  const r = await call(['check', '--json', gone]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  assert.deepEqual(JSON.parse(r.stdout), [{ file: gone, check: 'read', rule: 'read', path: '', message: 'no such file' }]);
});

test('check without --json still names the bad file on stderr', async () => {
  const r = await call(['check', tmp]);
  assert.equal(r.status, 2);
  assert.equal(r.stderr, `${cut}: bad JSON at line 1, column 13: the text ends too early\n`);
  assert.equal(r.stdout, 'validate: 0 problems\nlint: 0 problems\nlinks: 0 problems\n');
});
