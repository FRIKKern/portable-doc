import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TABLE } from '../text/alias-table.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const cli = (...args) => spawnSync(process.execPath, [BIN, 'upgrade', ...args], { encoding: 'utf8', input: '' });

test('upgrade --names prints each old name with its current name and reason', () => {
  const r = cli('--names');
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, Object.keys(TABLE.aliases).length);
  assert.ok(lines.includes(`asciicast.poster -> posterAt: ${TABLE.aliases['asciicast.poster'].reason}`), r.stdout);
  const owners = lines.map((l) => l.slice(0, l.indexOf(' ')).replace(/\.[^.]*$/, ''));
  assert.deepEqual(owners, [...owners].sort());
});

test('upgrade --names --json has one row per alias table key, with from, to and reason', () => {
  const r = cli('--names', '--json');
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((row) => `${row.owner}.${row.from}`).sort(), Object.keys(TABLE.aliases).sort());
  for (const row of rows) {
    const alias = TABLE.aliases[`${row.owner}.${row.from}`];
    assert.equal(`${row.owner}.${row.to}`, alias.to);
    assert.equal(row.reason, alias.reason);
  }
});

test('upgrade --names with a file or a doc flag is a usage error, exit 2', () => {
  for (const args of [['--names', 'doc.json'], ['--names', '--check'], ['--names', '--write', 'doc.json'], ['--names', '-o', 'out.json']]) {
    const r = cli(...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /--names/);
  }
});
