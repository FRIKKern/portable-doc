import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TABLE } from '../text/alias-table.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('upgrade --names prints one line per old name: owner.old -> current: reason', async () => {
  const r = await call(['upgrade', '--names']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, Object.keys(TABLE.aliases).length);
  assert.ok(lines.includes(`asciicast.poster -> posterAt: ${TABLE.aliases['asciicast.poster'].reason}`), r.stdout);
  assert.ok(lines.includes(`heading.text -> content: ${TABLE.aliases['heading.text'].reason}`), r.stdout);
  const owners = lines.map((l) => l.slice(0, l.indexOf(' ')).replace(/\.[^.]*$/, ''));
  assert.deepEqual(owners, [...owners].sort());
});

test('upgrade --names --json prints one { owner, from, to, reason } row per alias table key', async () => {
  const r = await call(['upgrade', '--names', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.equal(rows.length, Object.keys(TABLE.aliases).length);
  for (const [key, { to, reason }] of Object.entries(TABLE.aliases)) {
    const row = rows.find((x) => `${x.owner}.${x.from}` === key);
    assert.ok(row, key);
    assert.deepEqual(Object.keys(row), ['owner', 'from', 'to', 'reason']);
    assert.equal(`${row.owner}.${row.to}`, to);
    assert.equal(row.reason, reason);
  }
  assert.deepEqual(rows.find((x) => x.owner === 'task-detail.task.criteria[]'), {
    owner: 'task-detail.task.criteria[]', from: 'criterion', to: 'text', reason: TABLE.aliases['task-detail.task.criteria[].criterion'].reason,
  });
});

test('upgrade --names with a file, or with --check, is a usage error', async () => {
  const withFile = await call(['upgrade', '--names', 'doc.json']);
  assert.equal(withFile.status, 2);
  assert.equal(withFile.stdout, '');
  assert.match(withFile.stderr, /--names/);
  const withCheck = await call(['upgrade', '--names', '--check']);
  assert.equal(withCheck.status, 2);
  assert.equal(withCheck.stdout, '');
});
