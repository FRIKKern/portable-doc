// SPDX-License-Identifier: Apache-2.0
// fromCrontab shows a URL's password as (hidden) wherever it writes one: in a setting's value whose name holds no
// secret word (DATABASE_URL=postgres://user:password@host) and anywhere in a job's command (curl https://user:password@host),
// not only after a leading secret-named NAME=. The user name, host and path stay as written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCrontab } from './crontab-import.js';

const cells = (src) => JSON.stringify(fromCrontab(src).doc.blocks.filter((b) => b.type === 'table').map((b) => b.rows));

test("a setting's value keeps its URL's password hidden", () => {
  const out = cells('DATABASE_URL=postgres://app:Synth3ticPw@db.example/main\n0 2 * * * /usr/bin/job\n');
  assert.doesNotMatch(out, /Synth3ticPw/);
  assert.match(out, /postgres:\/\/app:\(hidden\)@db\.example\/main/);
});

test("a job's command keeps its URL's password hidden", () => {
  const out = cells('0 2 * * * curl -s https://bob:Synth3ticPw@backup.example/run\n');
  assert.doesNotMatch(out, /Synth3ticPw/);
  assert.match(out, /curl -s https:\/\/bob:\(hidden\)@backup\.example\/run/);
});

test('a system crontab command keeps its URL password hidden, its user kept', () => {
  const out = JSON.stringify(fromCrontab('0 2 * * * root curl https://bob:Synth3ticPw@backup.example/run\n', undefined, { system: true }).doc);
  assert.doesNotMatch(out, /Synth3ticPw/);
  assert.match(out, /"root"/);
});

test('a secret-named setting and a plain URL stay as before', () => {
  const out = cells('API_TOKEN=abc123\nHOME_URL=https://example.org/x\n0 2 * * * API_KEY=zz9 /usr/bin/job\n');
  assert.doesNotMatch(out, /abc123|zz9/);
  assert.match(out, /https:\/\/example\.org\/x/);
});
