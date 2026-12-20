// Pins scripts/rerun-guard.mjs (decision 0024): what it reads from an earlier attempt's log, which test files
// count as timing tests, how it runs one test on a tree, its verdict over the pairs, and that a first attempt
// does nothing while a rerun that cannot read what failed before fails.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { earlierTimingFailures, failedTests, runTest, timingFiles, verdict } from './rerun-guard.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const guard = path.join(root, 'scripts/rerun-guard.mjs');
const { NODE_TEST_CONTEXT, GITHUB_TOKEN, ...cleanEnv } = process.env;

// The shape of an Actions log of the check: timestamps, colour codes, TAP from node --test.
const LOG = [
  '2026-12-17T19:52:53.2357587Z # Subtest: a raw tag scales with the source length (census v2 H)',
  '2026-12-17T19:52:53.2358912Z ok 2946 - a raw tag scales with the source length (census v2 H)',
  '2026-12-17T19:52:53.2360360Z # Subtest: a backtick in a raw text scales with the source length (census v2 F)',
  '2026-12-17T19:52:53.2361203Z not ok 2947 - a backtick in a raw text scales with the source length (census v2 F)',
  '2026-12-17T19:52:53.2361350Z   ---',
  '2026-12-17T19:52:53.2361517Z   duration_ms: 8722.315086',
  "2026-12-17T19:52:53.2362373Z   location: '/home/runner/work/portable-doc/portable-doc/packages/text/raw-text-blocks.test.mjs:340:1'",
  "2026-12-17T19:52:53.2363006Z   error: '4x input used 6.20x CPU: w0x <style>'",
  '2026-12-17T19:52:53.2363735Z   ...',
  '2026-12-17T19:52:53.2368179Z # Subtest: text stays shown (\\#3109)',
  '2026-12-17T19:52:53.2368639Z \x1b[31mnot ok 2948 - text stays shown (\\#3109)\x1b[0m',
  '2026-12-17T19:52:53.2368783Z   ---',
  "2026-12-17T19:52:53.2368784Z   location: '/home/runner/work/portable-doc/portable-doc/scripts/check-workflow.test.mjs:12:1'",
  '2026-12-17T19:52:53.2368785Z   error: |-',
  '2026-12-17T19:52:53.2368786Z     Expected values to be strictly equal:',
  '2026-12-17T19:52:53.2368787Z   ...',
  '2026-12-17T19:52:53.2368788Z     not ok 1 - a subtest, counted with its parent',
  "2026-12-17T19:52:53.2368789Z       location: '/home/runner/work/portable-doc/portable-doc/scripts/other.test.mjs:1:1'",
  '2026-12-17T19:52:53.2368790Z not ok 2949 - a known gap # TODO',
  "2026-12-17T19:52:53.2368791Z   location: '/home/runner/work/portable-doc/portable-doc/scripts/todo.test.mjs:1:1'",
  '2026-12-17T19:52:53.2368792Z not ok 2950 - /home/runner/work/portable-doc/portable-doc/packages/mcp/broken.test.mjs',
  '2026-12-17T19:54:22.5654208Z # pass 4061',
].join('\n');

test('an earlier log gives each failed top-level test with its file and first error line, and nothing else', () => {
  assert.deepEqual(failedTests(LOG), [
    { file: 'packages/text/raw-text-blocks.test.mjs', name: 'a backtick in a raw text scales with the source length (census v2 F)', error: '4x input used 6.20x CPU: w0x <style>' },
    { file: 'scripts/check-workflow.test.mjs', name: 'text stays shown (#3109)', error: 'Expected values to be strictly equal:' },
    { file: 'packages/mcp/broken.test.mjs', name: '/home/runner/work/portable-doc/portable-doc/packages/mcp/broken.test.mjs', error: '' },
  ]);
  assert.deepEqual(failedTests('ok 1 - fine\n# pass 1\n'), []);
});

test('a timing test file imports a timing library, itself or through a helper; the libraries and nothing else count', () => {
  const real = timingFiles();
  for (const f of ['packages/text/raw-text-blocks.test.mjs', 'packages/text/template-content.test.mjs', 'scripts/cpu-budget.test.mjs', 'scripts/perf-budget.test.mjs', 'scripts/growth-ratio.test.mjs']) {
    assert.ok(real.has(f), `${f} is a timing test file`);
  }
  assert.ok(!real.has('scripts/check-workflow.test.mjs'));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rerun-guard-'));
  try {
    const put = (file, text) => (fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }), fs.writeFileSync(path.join(dir, file), text));
    put('scripts/lib/cpu-budget.mjs', "import { threadCpu } from './thread-cpu.mjs';\n");
    put('scripts/lib/thread-cpu.mjs', 'export const threadCpu = 1;\n');
    put('packages/x/helper.mjs', "export * from '../../scripts/lib/cpu-budget.mjs';\n");
    put('packages/x/a.test.mjs', "import { underBudget } from './helper.mjs';\n");
    put('packages/x/c.test.mjs', "const m = await import('../../scripts/lib/thread-cpu.mjs');\n");
    put('packages/x/b.test.mjs', "import assert from 'node:assert';\n");
    put('packages/editor/d.test.mjs', "import { underBudget } from '../x/helper.mjs';\n");
    put('packages/x/node_modules/e.test.mjs', "import '../../../scripts/lib/cpu-budget.mjs';\n");
    const found = timingFiles(dir);
    for (const f of ['packages/x/helper.mjs', 'packages/x/a.test.mjs', 'packages/x/c.test.mjs']) assert.ok(found.has(f), f);
    for (const f of ['packages/x/b.test.mjs', 'packages/editor/d.test.mjs', 'packages/x/node_modules/e.test.mjs']) assert.ok(!found.has(f), f);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('head is over the bar when it fails more runs than base, or more than half of its own', () => {
  const pairs = (base, head) => [...base].map((b, i) => ({ base: { p: 'pass', f: 'fail', a: 'absent' }[b], head: { p: 'pass', f: 'fail' }[head[i]] }));
  assert.equal(verdict(pairs('ppppppp', 'ppppppp')).over, false);
  // The runner, not the change: base fails as often as head.
  assert.equal(verdict(pairs('ffppppp', 'pfpfppp')).over, false);
  assert.equal(verdict(pairs('ppppppp', 'ppfpppp')).over, true);
  assert.equal(verdict(pairs('ffffppp', 'fffffpp')).over, true);
  // Base fails as often, but head fails most of its runs: still over.
  assert.equal(verdict(pairs('ffffppf', 'fffpfpf')).over, true);
  // A test new on head has no base to excuse a failure.
  assert.deepEqual(verdict(pairs('aaaaaaa', 'ppppppp')), { over: false, headFails: 0, baseFails: 0, baseAbsent: true, runs: 7 });
  assert.equal(verdict(pairs('aaaaaaa', 'pppfppp')).over, true);
});

test('one test runs alone on a tree, by its exact name: pass, fail with its error, or absent', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rerun-guard-'));
  try {
    fs.mkdirSync(path.join(dir, 'scripts'));
    fs.writeFileSync(path.join(dir, 'scripts/t.test.mjs'), [
      "import assert from 'node:assert/strict';",
      "import { test } from 'node:test';",
      "test('slow (census v2 F) #1 [a+b]', () => { assert.ok(false, '4x input used 7.00x CPU'); });",
      "test('slow (census v2 F) #1 [a+b] and more', () => {});",
      "test('fast', async (t) => { await t.test('inner', () => {}); });",
      '',
    ].join('\n'));
    assert.deepEqual(runTest(dir, { file: 'scripts/t.test.mjs', name: 'slow (census v2 F) #1 [a+b]' }), { result: 'fail', error: '4x input used 7.00x CPU' });
    assert.deepEqual(runTest(dir, { file: 'scripts/t.test.mjs', name: 'fast' }), { result: 'pass', error: '' });
    assert.deepEqual(runTest(dir, { file: 'scripts/t.test.mjs', name: 'gone' }), { result: 'absent', error: '' });
    assert.deepEqual(runTest(dir, { file: 'scripts/none.test.mjs', name: 'fast' }), { result: 'absent', error: '' });
    assert.equal(runTest(dir, { file: 'scripts/t.test.mjs', name: 'scripts/t.test.mjs' }).result, 'fail');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the earlier attempts are read through the API: the same job, failed, its log through the redirect, timing failures apart', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(`${req.url} ${req.headers.authorization ?? 'no token'}`);
    const jobs = (conclusion) => JSON.stringify({ jobs: [{ id: 11, name: 'test 1/2', conclusion: 'success' }, { id: conclusion === 'failure' ? 22 : 33, name: 'test 2/2', conclusion }] });
    if (req.url.startsWith('/repos/o/r/actions/runs/9/attempts/1/jobs')) res.end(jobs('failure'));
    else if (req.url.startsWith('/repos/o/r/actions/runs/9/attempts/2/jobs')) res.end(jobs('success'));
    else if (req.url === '/repos/o/r/actions/jobs/22/logs') res.writeHead(302, { location: `http://127.0.0.1:${server.address().port}/blob/22` }).end();
    else if (req.url === '/blob/22') res.end(LOG);
    else res.writeHead(404).end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const timing = new Set(['packages/text/raw-text-blocks.test.mjs']);
    const got = await earlierTimingFailures({ apiUrl: `http://127.0.0.1:${server.address().port}`, repo: 'o/r', runId: 9, attempt: 3, job: 'test 2/2', token: 't0k', timing });
    assert.deepEqual(got.timing.map((t) => [t.attempt, t.file, t.error]), [[1, 'packages/text/raw-text-blocks.test.mjs', '4x input used 6.20x CPU: w0x <style>']]);
    assert.deepEqual(got.unrelated.map((t) => t.file), ['scripts/check-workflow.test.mjs', 'packages/mcp/broken.test.mjs']);
    // Attempt 2 of the job passed, so only attempt 1's log is read; the signed address gets no token.
    assert.deepEqual(seen.map((s) => s.replace(/\?.*? /, ' ')), [
      '/repos/o/r/actions/runs/9/attempts/1/jobs Bearer t0k',
      '/repos/o/r/actions/jobs/22/logs Bearer t0k',
      '/blob/22 no token',
      '/repos/o/r/actions/runs/9/attempts/2/jobs Bearer t0k',
    ]);
  } finally {
    server.close();
  }
});

test('a first attempt prints one line and does nothing; a rerun that cannot read what failed before fails', () => {
  const run = (env) => spawnSync(process.execPath, [guard], { cwd: root, encoding: 'utf8', env: { ...cleanEnv, GITHUB_RUN_ATTEMPT: '', RERUN_GUARD_JOB: '', GITHUB_RUN_ID: '', ...env } });
  for (const attempt of ['1', '']) {
    const first = run({ GITHUB_RUN_ATTEMPT: attempt });
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.stdout, `rerun-guard: attempt ${attempt || 1} of this run, so there is no earlier failure to measure\n`);
  }
  const blind = run({ GITHUB_RUN_ATTEMPT: '2', RERUN_GUARD_JOB: 'test 1/2', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '9' });
  assert.equal(blind.status, 1);
  assert.match(blind.stderr, /cannot read what failed before\. It fails rather than pass unread/);
});
