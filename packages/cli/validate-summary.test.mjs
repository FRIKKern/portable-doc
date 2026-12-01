// SPDX-License-Identifier: Apache-2.0
// validate --summary and explain --summary end a run with how many docs were
// valid, invalid and unreadable, and the errors per code, most frequent first;
// as text lines, a JSON summary object, or one GitHub ::notice line. Exit codes do not change.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { summary } from './check-summary.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-summary-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (name, text) => fs.writeFileSync(path.join(tmp, name), text);

put('a.json', JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.' }] }));
put('b.json', JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Again.' }] }));
put('c.json', JSON.stringify({ blocks: [{ type: 'nope' }] }));
put('d.json', JSON.stringify({ blocks: [{ type: 'gone' }] }));
put('e.json', '{ not json');

const counts = { docs: 5, valid: 2, invalid: 2, unreadable: 1, codes: [{ code: 'unknown_block_type', errors: 2, docs: 2 }] };

test('validate --summary ends the text with the doc counts and the errors per code, and still exits 2', async () => {
  const r = await call(['validate', '--summary', tmp]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /e\.json: bad JSON/);
  assert.deepEqual(r.stdout.trimEnd().split('\n').slice(-2), ['5 docs: 2 valid, 2 invalid, 1 unreadable', 'unknown_block_type 2 in 2 docs']);
  assert.ok(!(await call(['validate', tmp])).stdout.includes('5 docs'), 'no summary without the flag');
});

test('validate --summary --json adds the same counts as summary', async () => {
  const r = await call(['validate', '--summary', '--json', tmp]);
  assert.equal(r.status, 2);
  assert.deepEqual(JSON.parse(r.stdout).summary, counts);
  assert.equal(JSON.parse((await call(['validate', '--json', tmp])).stdout).summary, undefined);
});

test('validate --summary --github prints the summary as one ::notice line', async () => {
  const r = await call(['validate', '--summary', '--github', tmp]);
  assert.equal(r.status, 2);
  const notices = r.stdout.split('\n').filter((l) => l.startsWith('::notice'));
  assert.deepEqual(notices, ['::notice title=summary::5 docs: 2 valid, 2 invalid, 1 unreadable; unknown_block_type 2 in 2 docs']);
});

test('explain --summary ends with the same lines', async () => {
  const r = await call(['explain', '--summary', tmp]);
  assert.equal(r.status, 2);
  assert.deepEqual(r.stdout.trimEnd().split('\n').slice(-2), ['5 docs: 2 valid, 2 invalid, 1 unreadable', 'unknown_block_type 2 in 2 docs']);
  assert.deepEqual(JSON.parse((await call(['explain', '--summary', '--json', tmp])).stdout).summary, counts);
});

test('summary puts the code with the most errors first, then the most docs, then by name', () => {
  const doc = (...codes) => ({ ok: false, errors: codes.map((code) => ({ code })) });
  const s = summary([doc('b', 'b', 'c'), doc('a', 'c'), { ok: true, errors: [] }, { failure: { kind: 'read' } }]);
  assert.deepEqual(s, {
    docs: 4,
    valid: 1,
    invalid: 2,
    unreadable: 1,
    codes: [
      { code: 'c', errors: 2, docs: 2 },
      { code: 'b', errors: 2, docs: 1 },
      { code: 'a', errors: 1, docs: 1 },
    ],
  });
});
