// The check workflow runs all of `npm run check`, split into parallel jobs, and its job named check (the
// required one) is red unless every other job succeeded. scripts/test-files.mjs --shard splits the root
// tests so that the shards together run each test file exactly once.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
// code is this repository's own (a push, a pull request whose head branch lives here, or the Barkpark sync's
// workflow_dispatch on sync/barkpark, decision 0018); everything else, a fork's pull request above all, runs on
// ubuntu-latest. Pinned whole so the fork guard cannot quietly go.
const RUNS_ON =
  "    runs-on: ${{ (vars.USE_STUDIO_RUNNER == 'true' && (github.event_name == 'push' || github.event.pull_request.head.repo.full_name == github.repository || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/sync/barkpark'))) && fromJSON('[\"self-hosted\",\"studio-pd\"]') || 'ubuntu-latest' }}";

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

// The rerun guard (scripts/rerun-guard.mjs, decision 0024) runs in every attempt, with no step-level if:, before
// the tests: on a first attempt it only says so, and on a rerun it measures an earlier timing failure on base and
// head. It alone gets the token, which reads this run's earlier attempts (actions: read) and nothing more.
test('the test job runs shards 1 and 2 of 2, check:fast in shard 1, the rerun guard before the tests, one red shard does not cancel the other, and a hung shard stops at 30 min (70 on a rerun)', () => {
  assert.equal(
    jobs().test,
    [
      '    name: test ${{ matrix.shard }}/2',
      RUNS_ON,
      '    timeout-minutes: ${{ github.run_attempt > 1 && 70 || 30 }}',
      '    permissions:',
      '      contents: read',
      '      actions: read',
      '    strategy:',
      '      fail-fast: false',
      '      matrix:',
      '        include:',
      "          - { shard: 1, first: 'check:fast' }",
      "          - { shard: 2, first: 'react:build' }",
      ...STEPS,
      '      - run: npm run ${{ matrix.first }}',
      '      - run: node scripts/rerun-guard.mjs',
      '        timeout-minutes: 40',
      '        env:',
      '          RERUN_GUARD_JOB: test ${{ matrix.shard }}/2',
      '          RERUN_GUARD_BASE: ${{ github.event.pull_request.base.sha || github.event.before }}',
      '          GITHUB_TOKEN: ${{ github.token }}',
      '      - run: node scripts/test-files.mjs --run --shard=${{ matrix.shard }}/2',
    ].join('\n'),
  );
  // RERUN_GUARD_JOB is the job's name above: the guard looks the shard up by it in the earlier attempts.
  assert.equal(text.split('${{ github.token }}').length, 2, 'the token is passed to the rerun guard and nowhere else');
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
      '    timeout-minutes: 5',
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

// Z8. Independent witnesses from both collection roots. A canned list
// otherwise agrees with shards computed from that same list.
test('Z8 the collector lists the actual script and MCP tests', { timeout: 5000 }, () => {
  const whole = spawnSync(process.execPath, ['scripts/test-files.mjs'], { cwd: root, encoding: 'utf8', timeout: 4000 });
  assert.equal(whole.status, 0, whole.stderr);
  const files = whole.stdout.trim().split('\n');
  for (const dir of ['scripts', 'packages/mcp']) {
    const expected = fs.readdirSync(new URL(dir, root)).filter((name) => name.endsWith('.test.mjs')).sort();
    assert.ok(expected.length > 0, dir);
    assert.deepEqual(files.filter((file) => file.startsWith(dir + '/')).sort(), expected.map((name) => dir + '/' + name));
  }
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

// Z8. Run the actual collector with one synthetic file and two valid shards.
// Record its directory reads and intercept child launches so even a broken
// guard cannot start unbounded Node discovery. No test execution or CI timing.
test('Z8 refuses an empty shard of a non-empty suite before launching Node', { timeout: 5000 }, () => {
  const preload = `
    import fs from 'node:fs';
    import child from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import path from 'node:path';
    let reads = 0;
    fs.readdirSync = (dir, options) => {
      if (options?.withFileTypes) return [];
      if (path.basename(dir) !== 'scripts') throw new Error('unexpected directory');
      reads++;
      return ['only.test.mjs'];
    };
    child.spawnSync = (cmd, args) => {
      if (cmd !== 'git') console.log(JSON.stringify(args));
      return { status: 0, stdout: '' };
    };
    syncBuiltinESMExports();
    process.on('exit', () => console.log('suite reads', reads));
  `;
  const run = (...args) => spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(preload), 'scripts/test-files.mjs', ...args,
  ], { cwd: root, encoding: 'utf8', timeout: 1200, env: { ...process.env, TEST_CONCURRENCY: '' } });

  const first = run('--shard=1/2', '--run');
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stderr, 'test-files: shard 1/2 has 1 of 1 test files\n');
  assert.equal(first.stdout, '["--test","scripts/only.test.mjs"]\nsuite reads 1\n');
  for (const args of [[], ['--run']]) {
    const empty = run('--shard=2/2', ...args);
    assert.equal(empty.status, 1, empty.stderr);
    assert.equal(empty.stderr, 'test-files: shard 2/2 has no test files\n');
    assert.equal(empty.stdout, 'suite reads 1\n');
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

test('a test file deeper than the run looks fails the list by name before anything runs, saying where to move it, unless run elsewhere', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-layout-'));
  try {
    const put = (file, text = '') => (fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }), fs.writeFileSync(path.join(dir, file), text));
    put('scripts/test-files.mjs', fs.readFileSync(new URL('scripts/test-files.mjs', root), 'utf8'));
    // A deeper test, and none the run should look at: the editor copy, installed modules, build output, dot folders,
    // other endings, and a file RUN_ELSEWHERE names.
    for (const file of ['scripts/a.test.mjs', 'packages/mcp/b.test.mjs', 'packages/editor/src/f.test.mjs', 'packages/mcp/node_modules/x/g.test.mjs', 'packages/mcp/dist/h.test.mjs', 'scripts/.cache/i.test.mjs', 'packages/react/tests/j.test.ts', 'packages/code/src/__reader_tabs.test.mjs']) put(file);
    const run = (...args) => spawnSync(process.execPath, [path.join(dir, 'scripts', 'test-files.mjs'), ...args], { cwd: dir, encoding: 'utf8' });
    const clean = run();
    assert.equal(clean.status, 0, clean.stderr);
    assert.deepEqual(clean.stdout.trim().split('\n'), ['scripts/a.test.mjs', 'packages/mcp/b.test.mjs']);

    put('packages/mcp/tools/c.test.mjs', "throw new Error('it ran');\n");
    put('scripts/lib/d.test.mjs');
    for (const args of [[], ['--run'], ['--shard=1/2']]) {
      const r = run(...args);
      assert.equal(r.status, 1, args.join(' ') || 'list');
      assert.equal(r.stdout, '', args.join(' ') || 'list');
      const lines = r.stderr.trim().split('\n');
      assert.equal(lines.length, 2, r.stderr);
      assert.match(lines[0], /^test-files: scripts\/lib\/d\.test\.mjs is deeper than the root test run looks, so npm run check and CI never run it\. Move it to scripts\/d\.test\.mjs /);
      assert.match(lines[1], /^test-files: packages\/mcp\/tools\/c\.test\.mjs is deeper .* Move it to packages\/mcp\/c\.test\.mjs .*add it to RUN_ELSEWHERE in scripts\/test-files\.mjs/);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('every file RUN_ELSEWHERE names is there, and deeper than the run looks', () => {
  const src = fs.readFileSync(new URL('scripts/test-files.mjs', root), 'utf8');
  const named = [...src.slice(src.indexOf('const RUN_ELSEWHERE = {')).split('};')[0].matchAll(/^\s+'([^']+\.test\.mjs)':/gm)].map((m) => m[1]);
  assert.ok(named.length > 0);
  for (const f of named) {
    assert.ok(fs.existsSync(new URL(f, root)), `Fix: ${f} is in RUN_ELSEWHERE in scripts/test-files.mjs but is gone; take its row off`);
    assert.ok(f.split('/').length > (f.startsWith('packages/') ? 3 : 2), `Fix: ${f} is one the run collects; take its row off RUN_ELSEWHERE`);
  }
});

// Throwaway proof for #3709, never merged: an unrelated (not timing) failure in attempt 1 only.
test('proof for #3709: an unrelated failure in attempt 1 only', () => {
  assert.notEqual(process.env.GITHUB_RUN_ATTEMPT, '1', 'proof for #3709: attempt 1 fails this non-timing test on purpose');
});
