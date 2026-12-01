// SPDX-License-Identifier: Apache-2.0
// check --json lists a file it cannot read or parse as a row of its JSON list, so a
// script reading stdout sees why it exited 2; without --json the line stays on stderr.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-json-read-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = path.join(tmp, 'docs');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'a-clean.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Boats leave at noon.' }] }] }));
fs.writeFileSync(path.join(dir, 'b-bad.json'), '{"blocks": [');
const bad = path.join(dir, 'b-bad.json');

test('check --json lists a bad-JSON file as a read json row with its line and column, and stderr stays empty', async () => {
  const r = await call(['check', '--json', dir]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  const rows = JSON.parse(r.stdout);
  assert.equal(rows.length, 1, r.stdout);
  const [row] = rows;
  assert.deepEqual({ file: row.file, check: row.check, rule: row.rule, path: row.path }, { file: bad, check: 'read', rule: 'json', path: '' });
  assert.equal(typeof row.message, 'string');
  assert.ok(row.message.length > 0);
  assert.equal(row.line, 1, r.stdout);
  assert.ok(Number.isInteger(row.column) && row.column > 0, r.stdout);
});

test('check --json lists a file that is not there as a read read row', async () => {
  const gone = path.join(tmp, 'gone.json');
  const r = await call(['check', '--json', gone]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  const rows = JSON.parse(r.stdout);
  assert.equal(rows.length, 1, r.stdout);
  assert.equal(rows[0].file, gone);
  assert.equal(rows[0].check, 'read');
  assert.equal(rows[0].rule, 'read');
  assert.equal(rows[0].path, '');
  assert.ok(!('line' in rows[0]), r.stdout);
});

test('check without --json still names the bad file on stderr and keeps it out of stdout', async () => {
  const json = JSON.parse((await call(['check', '--json', dir])).stdout)[0];
  const r = await call(['check', dir]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stderr, `${bad}: ${json.message}\n`);
  assert.equal(r.stdout, 'validate: 0 problems\nlint: 0 problems\nlinks: 0 problems\n');
});
