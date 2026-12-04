// The check workflow runs all of `npm run check`, split into parallel jobs, and its job named check (the
// required one) is red unless every other job succeeded. scripts/test-files.mjs --shard splits the root
// tests so that the shards together run each test file exactly once.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import test from 'node:test';

const root = new URL('..', import.meta.url);
const text = fs.readFileSync(new URL('.github/workflows/check.yml', root), 'utf8');
const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'));
const list = (...args) => spawnSync(process.execPath, ['scripts/test-files.mjs', ...args], { cwd: root, encoding: 'utf8' });

/** { name: body } for each job under `jobs:`, comment lines left out. */
function jobs() {
  const out = {};
  let name = null;
  for (const line of text.slice(text.indexOf('\njobs:\n') + 7).split('\n')) {
    if (/^\S/.test(line)) break;
    const m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) out[(name = m[1])] = [];
    else if (name && !/^\s*#/.test(line)) out[name].push(line);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('\n')]));
}

test('npm run check is check:fast and then the root tests, the two parts the workflow runs', () => {
  assert.equal(pkg.scripts.check, 'npm run check:fast && node scripts/test-files.mjs --run');
  const { fast, test: shards } = jobs();
  assert.match(fast, /^ {6}- run: npm run check:fast$/m);
  assert.match(shards, /^ {6}- run: npm run react:build\n {6}- run: node scripts\/test-files\.mjs --run --shard=\$\{\{ matrix\.shard \}\}\/(\d+)$/m);
});

test('the test job runs shards 1 to N of N, and one red shard does not cancel the others', () => {
  const body = jobs().test;
  const n = Number(body.match(/--shard=\$\{\{ matrix\.shard \}\}\/(\d+)$/m)[1]);
  const shards = body.match(/^ {8}shard: \[([\d, ]+)\]$/m)[1].split(',').map(Number);
  assert.deepEqual(shards, Array.from({ length: n }, (_, i) => i + 1));
  assert.match(body, /^ {4}name: test \$\{\{ matrix\.shard \}\}\/(\d+)$/m);
  assert.equal(Number(body.match(/^ {4}name: test \$\{\{ matrix\.shard \}\}\/(\d+)$/m)[1]), n);
  assert.match(body, /^ {6}fail-fast: false$/m);
});

test('the job named check needs every other job, always runs, and is green only when all of them succeeded', () => {
  const all = jobs();
  const { check } = all;
  assert.ok(check, 'a job named check');
  assert.deepEqual(check.match(/^ {4}needs: \[(.*)\]$/m)[1].split(/,\s*/).sort(), Object.keys(all).filter((k) => k !== 'check').sort());
  assert.match(check, /^ {4}if: always\(\)$/m);
  assert.match(check, /NEEDS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(check, /jq -e 'length > 0 and all\(\.\[\]; \.result == "success"\)'/);
  assert.doesNotMatch(check, /continue-on-error|actions\/checkout|setup-node|\bnpm\b|\bnode\b/);
  assert.doesNotMatch(text, /continue-on-error/);
});

test('the shards together list every test file exactly once', () => {
  const whole = list();
  assert.equal(whole.status, 0, whole.stderr);
  const files = whole.stdout.trim().split('\n');
  for (const n of [1, 2, 4, 7]) {
    const seen = [];
    for (let i = 1; i <= n; i++) {
      const r = list(`--shard=${i}/${n}`);
      assert.equal(r.status, 0, r.stderr);
      const part = r.stdout.trim().split('\n');
      assert.ok(part.length > 0 && part[0], `shard ${i}/${n} is empty`);
      assert.match(r.stderr, new RegExp(`^test-files: shard ${i}/${n} has ${part.length} of ${files.length} test files$`, 'm'));
      seen.push(...part);
    }
    assert.deepEqual(seen.sort(), [...files].sort(), `${n} shards`);
  }
});

test('a shard that is not I/N with 1 <= I <= N is refused, before anything runs', () => {
  for (const arg of ['--shard=0/4', '--shard=5/4', '--shard=1/0', '--shard=a/b', '--shard=2', '--shard', '--shard=1/4/2']) {
    const r = list(arg);
    assert.equal(r.status, 1, arg);
    assert.equal(r.stderr, `test-files: ${arg} is not --shard=I/N with 1 <= I <= N\n`, arg);
    assert.equal(r.stdout, '', arg);
  }
});

test('every slow file test-files.mjs weighs is a test file it lists', () => {
  const src = fs.readFileSync(new URL('scripts/test-files.mjs', root), 'utf8');
  const named = [...src.slice(src.indexOf('const SLOW = {')).split('};')[0].matchAll(/'([^']+\.test\.mjs)'/g)].map((m) => m[1]);
  assert.ok(named.length > 0);
  const files = list().stdout.trim().split('\n');
  for (const f of named) assert.ok(files.includes(f), `${f} is weighed in test-files.mjs SLOW but is not a test file; rename or drop it there`);
});
