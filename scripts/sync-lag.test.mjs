// sync-lag counts Barkpark commits that touch the pack after SOURCE.json's stamp. Synthetic repos only: a bare
// "origin" and a full clone of it stand in for Barkpark, so the clone path runs with no network.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lagCommits, report, text } from './sync-lag.mjs';

const SCRIPT = fileURLToPath(new URL('./sync-lag.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-lag-'));
fs.writeFileSync(path.join(tmp, 'gitconfig'), '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CEILING_DIRECTORIES: tmp, GIT_TERMINAL_PROMPT: '0', BARKPARK_DIR: '' };
const sha = (c) => c.repeat(40);
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('only commits after the stamp that touch the pack count, oldest first', () => {
  const touching = [
    { sha: sha('c'), at: '2026-12-10T00:00:00.000Z' },
    { sha: sha('a'), at: '2026-12-01T00:00:00.000Z' }, // the stamp's own era: not after it
    { sha: sha('b'), at: '2026-12-09T00:00:00.000Z' },
  ];
  assert.deepEqual(lagCommits([sha('b'), sha('c'), sha('d')], touching).map((c) => c.sha), [sha('b'), sha('c')]);
  assert.deepEqual(lagCommits([], touching), []);
});

test('the report gives the lag, the oldest commit\'s age and the days since the last sync; nothing behind reads 0', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const behind = [{ sha: sha('b'), at: '2026-12-09T12:00:00.000Z' }, { sha: sha('c'), at: '2026-12-10T00:00:00.000Z' }];
  const r = report({ stamp: sha('a'), head: sha('d'), behind, lastSync: '2026-12-09T03:00:00.000Z', source: 'local clone' }, now);
  assert.deepEqual(r, { lag: 2, stamp: sha('a'), head: sha('d'), oldest: '2026-12-09T12:00:00.000Z', oldestHours: 48, lastSync: '2026-12-09T03:00:00.000Z', lastSyncDays: 2, source: 'local clone' });
  assert.match(text(r), /^sync lag: 2 Barkpark commits touch api\/priv\/portable_doc after the stamp aaaaaaaaaa \(Barkpark main dddddddddd\), the oldest 48 h old .*; last sync landed 2 d ago .* \[local clone\]\n$/);
  const zero = report({ stamp: sha('a'), head: sha('a'), behind: [], lastSync: null, source: 'gh api' }, now);
  assert.equal(zero.lag, 0);
  assert.equal(zero.oldest, null);
  assert.equal(zero.lastSyncDays, null);
  assert.equal(text(zero), 'sync lag: 0 Barkpark commits touch api/priv/portable_doc after the stamp aaaaaaaaaa (Barkpark main aaaaaaaaaa) [gh api]\n');
});

function commit(dir, file, n) {
  const at = `2026-12-0${n}T10:00:00Z`;
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), `synthetic ${n}\n`);
  execFileSync('git', ['-C', dir, 'add', '.'], { env });
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', `c${n}`], { env: { ...env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
  return execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { env, encoding: 'utf8' }).trim();
}

test('from a local clone: fetches main and counts the pack commits after the stamp', () => {
  const origin = path.join(tmp, 'origin.git');
  const work = path.join(tmp, 'work');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin], { env });
  execFileSync('git', ['init', '-q', '-b', 'main', work], { env });
  execFileSync('git', ['-C', work, 'remote', 'add', 'origin', origin], { env });
  const stamp = commit(work, 'api/priv/portable_doc/spec/a.json', 1);
  execFileSync('git', ['-C', work, 'push', '-q', 'origin', 'main'], { env });
  const clone = path.join(tmp, 'barkpark');
  execFileSync('git', ['clone', '-q', origin, clone], { env });
  // After the clone, so only a fetch sees them: one pack commit, one elsewhere, one more pack commit.
  const first = commit(work, 'api/priv/portable_doc/goldens/b.json', 2);
  commit(work, 'api/lib/other.ex', 3);
  const last = commit(work, 'api/priv/portable_doc/spec/a.json', 4);
  execFileSync('git', ['-C', work, 'push', '-q', 'origin', 'main'], { env });

  const root = path.join(tmp, 'root');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'SOURCE.json'), JSON.stringify({ commit: stamp }));
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, '--root', root, '--barkpark', clone, ...args], { env, encoding: 'utf8' });

  const stale = run('--json', '--no-fetch');
  assert.equal(stale.status, 0, stale.stderr);
  assert.deepEqual([JSON.parse(stale.stdout).lag, JSON.parse(stale.stdout).source], [0, 'local clone']);

  const r = run('--json');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.lag, 2);
  assert.equal(out.head, last);
  assert.equal(out.oldest, '2026-12-02T10:00:00.000Z');
  assert.equal(out.source, 'local clone');
  assert.equal(out.lastSync, null, 'root is no git repo, so no sync has landed there');
  assert.ok(first);

  fs.writeFileSync(path.join(root, 'SOURCE.json'), JSON.stringify({ commit: last }));
  assert.match(run().stdout, /^sync lag: 0 Barkpark commits /);
});

test('a SOURCE.json with no commit, or an unknown flag, fails with a reason and no number', () => {
  const root = path.join(tmp, 'bad');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'SOURCE.json'), '{}');
  const r = spawnSync(process.execPath, [SCRIPT, '--root', root], { env, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /SOURCE.json has no 40-hex commit/);
  const flag = spawnSync(process.execPath, [SCRIPT, '--nope'], { env, encoding: 'utf8' });
  assert.equal(flag.status, 1);
  assert.match(flag.stderr, /usage:/);
});
