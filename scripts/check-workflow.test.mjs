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

// Each job is pinned whole (comment lines aside): a step-level if:, an `|| true` or an `exit 0` could make a
// job report success without running what it should. A deliberate change to the workflow updates these too.
// Where each job runs: the owner's Studio only when the repository variable USE_STUDIO_RUNNER is 'true' and the
// code is this repository's own (a push, or a pull request whose head branch lives here); everything else,
// a fork's pull request above all, runs on ubuntu-latest. Pinned whole so the fork guard cannot quietly go.
const RUNS_ON =
  "    runs-on: ${{ (vars.USE_STUDIO_RUNNER == 'true' && (github.event_name == 'push' || github.event.pull_request.head.repo.full_name == github.repository)) && fromJSON('[\"self-hosted\",\"studio-pd\"]') || 'ubuntu-latest' }}";

const STEPS = [
  '    steps:',
  '      - run: echo "TMPDIR=$RUNNER_TEMP" >> "$GITHUB_ENV"',
  '      - uses: actions/checkout@v5',
  '        with:',
  '          fetch-depth: 0',
  '          persist-credentials: false',
  '      - uses: actions/setup-node@v5',
  '        with: { node-version: 22 }',
  '      - run: npm ci',
];

test('npm run check is check:fast and then the root tests, the two parts the workflow runs', () => {
  assert.equal(pkg.scripts.check, 'npm run check:fast && node scripts/test-files.mjs --run');
});

test('the test job runs shards 1 and 2 of 2, check:fast in shard 1, and one red shard does not cancel the other', () => {
  assert.equal(
    jobs().test,
    [
      '    name: test ${{ matrix.shard }}/2',
      RUNS_ON,
      '    strategy:',
      '      fail-fast: false',
      '      matrix:',
      '        include:',
      "          - { shard: 1, first: 'check:fast' }",
      "          - { shard: 2, first: 'react:build' }",
      ...STEPS,
      '      - run: npm run ${{ matrix.first }}',
      '      - run: node scripts/test-files.mjs --run --shard=${{ matrix.shard }}/2',
    ].join('\n'),
  );
});

test('the job named check needs every other job, always runs, runs no repo code, and is green only when all of them succeeded', () => {
  const all = jobs();
  assert.deepEqual(Object.keys(all), ['test', 'check']);
  assert.equal(
    all.check,
    [
      '    if: always()',
      '    needs: [test]',
      RUNS_ON,
      '    steps:',
      '      - env:',
      '          NEEDS: ${{ toJSON(needs) }}',
      '        run: |',
      `          echo "$NEEDS" | jq -r 'to_entries[] | "\\(.key): \\(.value.result)"'`,
      `          echo "$NEEDS" | jq -e 'length > 0 and all(.[]; .result == "success")' > /dev/null`,
      '',
    ].join('\n'),
  );
  assert.doesNotMatch(text, /continue-on-error/);
});

test('every job runs on the Studio only for this repository\'s own code with the variable on, else on ubuntu-latest', () => {
  const lines = text.split('\n').filter((l) => /^\s*runs-on:/.test(l));
  assert.deepEqual(lines, [RUNS_ON, RUNS_ON]);
  // The trigger stays push to main and pull_request: pull_request_target would hand a fork's code a token and the
  // Studio's label, so it must never appear here.
  assert.doesNotMatch(text, /pull_request_target|workflow_run/);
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
  for (const arg of ['--shard=0/4', '--shard=5/4', '--shard=1/0', '--shard=a/b', '--shard=2', '--shard', '--shard=1/4/2', '--shard=1/4 --shard=2/4']) {
    const r = list(...arg.split(' '));
    assert.equal(r.status, 1, arg);
    assert.equal(r.stderr, `test-files: ${arg} is not --shard=I/N with 1 <= I <= N\n`, arg);
    assert.equal(r.stdout, '', arg);
  }
});

test('TEST_CONCURRENCY must be a whole number from 1 up, and is refused before anything runs', () => {
  for (const bad of ['0', '-1', '1.5', 'six', ' 6', '6 ']) {
    const r = spawnSync(process.execPath, ['scripts/test-files.mjs'], { cwd: root, encoding: 'utf8', env: { ...process.env, TEST_CONCURRENCY: bad } });
    assert.equal(r.status, 1, bad);
    assert.equal(r.stderr, `test-files: TEST_CONCURRENCY=${bad} is not a whole number from 1 up\n`, bad);
    assert.equal(r.stdout, '', bad);
  }
  for (const good of ['1', '6', '']) {
    const r = spawnSync(process.execPath, ['scripts/test-files.mjs', '--shard=1/2'], { cwd: root, encoding: 'utf8', env: { ...process.env, TEST_CONCURRENCY: good } });
    assert.equal(r.status, 0, `${JSON.stringify(good)}: ${r.stderr}`);
  }
});

test('every slow file test-files.mjs weighs is a test file it lists', () => {
  const src = fs.readFileSync(new URL('scripts/test-files.mjs', root), 'utf8');
  const named = [...src.slice(src.indexOf('const SLOW = {')).split('};')[0].matchAll(/'([^']+\.test\.mjs)'/g)].map((m) => m[1]);
  assert.ok(named.length > 0);
  const files = list().stdout.trim().split('\n');
  for (const f of named) assert.ok(files.includes(f), `${f} is weighed in test-files.mjs SLOW but is not a test file; rename or drop it there`);
});
