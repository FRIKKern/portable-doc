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

test('upgrade --names prints one line per old name, with its owner, current name and why, and reads no doc', async () => {
  const r = await call(['upgrade', '--names']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, Object.keys(TABLE.aliases).length);
  const poster = lines.find((l) => l.startsWith('asciicast.poster -> '));
  assert.ok(poster, r.stdout);
  assert.equal(poster, `asciicast.poster -> posterAt: ${TABLE.aliases['asciicast.poster'].reason}`);
  assert.ok(lines.includes(`heading.text -> content: ${TABLE.aliases['heading.text'].reason}`), r.stdout);
});

test('upgrade --names --json has one { owner, from, to, reason } row per alias table key, sorted by owner', async () => {
  const r = await call(['upgrade', '--names', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => `${x.owner}.${x.from}`).sort(), Object.keys(TABLE.aliases).sort());
  for (const row of rows) {
    assert.deepEqual(Object.keys(row), ['owner', 'from', 'to', 'reason']);
    const entry = TABLE.aliases[`${row.owner}.${row.from}`];
    assert.equal(`${row.owner}.${row.to}`, entry.to);
    assert.equal(row.reason, entry.reason);
  }
  const owners = rows.map((x) => x.owner);
  assert.deepEqual(owners, [...owners].sort());
  assert.deepEqual(rows.find((x) => x.from === 'children' && x.owner === 'steps.steps[]'), { owner: 'steps.steps[]', from: 'children', to: 'blocks', reason: TABLE.aliases['steps.steps[].children'].reason });
});

test('upgrade --names with a file, --write or --check is a usage error and exits 2', async () => {
  for (const args of [['old.json'], ['old.json', '--write'], ['--check'], ['-o', 'out.json']]) {
    const r = await call(['upgrade', '--names', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /--names prints the old name table/);
  }
});
