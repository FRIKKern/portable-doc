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
import { PAIRS } from './lib/growth-ratio.mjs';
import { SLOWER, WARN, earlierPairs, earlierTimingFailures, failedTests, outcome, pairLine, runTest, timingFiles, verdict } from './rerun-guard.mjs';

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
  const side = { p: 'pass', f: 'fail', a: 'absent' };
  const pairs = (base, head) => [...base].map((b, i) => ({ base: { result: side[b], ms: 100 }, head: { result: side[head[i]], ms: 100 } }));
  assert.equal(verdict(pairs('ppppppp', 'ppppppp')).over, false);
  // The runner, not the change: base fails as often as head.
  assert.equal(verdict(pairs('ffppppp', 'pfpfppp')).over, false);
  assert.equal(verdict(pairs('ppppppp', 'ppfpppp')).over, true);
  assert.equal(verdict(pairs('ffffppp', 'fffffpp')).over, true);
  // Base fails as often, but head fails most of its runs: still over.
  assert.equal(verdict(pairs('ffffppf', 'fffpfpf')).over, true);
  // A test new on head has no base to excuse a failure, and no time to compare.
  const fresh = [...'ppppppp'].map(() => ({ base: { result: 'absent', ms: 0 }, head: { result: 'pass', ms: 100 } }));
  assert.deepEqual(verdict(fresh), { over: false, slower: false, untimed: false, headFails: 0, baseFails: 0, baseAbsent: true, runs: 7, timed: 0, ratio: null, low: null, high: null });
  fresh[3].head.result = 'fail';
  assert.equal(verdict(fresh).over, true);
});

test('head is slower when its time over base\'s has a median of SLOWER or more, over at least 7 timed pairs', () => {
  const pairs = (...ratios) => ratios.map((r) => ({ base: { result: 'pass', ms: 1000 }, head: { result: 'pass', ms: 1000 * r } }));
  // #3142's case: a constant cost per block reads the same growth ratio, passes every bar, and takes 1.35x to 1.72x the time.
  const constant = verdict(pairs(1.5, 1.45, 1.6, 1.38, 1.52, 1.7, 1.41));
  assert.deepEqual([constant.over, constant.slower, constant.ratio, constant.low, constant.high], [false, true, 1.5, 1.38, 1.7]);
  assert.equal(verdict(pairs(1.02, 0.97, 1.05, 0.99, 1.01, 1.08, 0.95)).slower, false);
  // The median decides: one slow pair does not make head slower, nor one quick pair excuse it.
  assert.equal(verdict(pairs(1, 1, 1, 3, 1, 1, 1)).slower, false);
  assert.equal(verdict(pairs(SLOWER, SLOWER, 0.5, SLOWER, 2, SLOWER, SLOWER)).slower, true);
  // Fewer than 7 pairs timed on both sides says nothing about speed.
  assert.equal(verdict(pairs(2, 2, 2, 2, 2, 2)).slower, false);
  // Pooled with an earlier rerun's 7 pairs: 14, with the median of the two middle ones.
  const pooled = verdict([...pairs(1.3, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3), ...pairs(1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1)]);
  assert.deepEqual([pooled.runs, pooled.timed, pooled.ratio, pooled.slower], [14, 14, 1.2000000000000002, true]);
});

test('from WARN to SLOWER the rerun goes on with a warning; under WARN head is no slower', () => {
  assert.deepEqual([WARN, SLOWER], [1.1, 1.2]);
  const pairs = (r) => Array.from({ length: PAIRS }, () => ({ base: { result: 'pass', ms: 1000 }, head: { result: 'pass', ms: 1000 * r } }));
  for (const [r, said] of [[1.09, 'same'], [WARN, 'warn'], [1.19, 'warn'], [SLOWER, 'slower']]) {
    const v = verdict(pairs(r));
    assert.equal(v.slower, said === 'slower', String(r));
    assert.equal(outcome(v), said, String(r));
  }
});

test('a test on base with fewer than PAIRS pairs timed on both fails closed (Z8), never "under the line"', () => {
  // No pair timed: no ratio at all.
  const none = verdict(Array.from({ length: PAIRS }, () => ({ base: { result: 'pass', ms: 0 }, head: { result: 'pass', ms: 0 } })));
  assert.deepEqual([none.over, none.slower, none.untimed, none.timed, none.ratio], [false, false, true, 0, null]);
  assert.equal(outcome(none), 'untimed');
  // One pair lost its time, six read 1.50x: too few to call it slower, and too few to pass it.
  const six = verdict([
    ...Array.from({ length: PAIRS - 1 }, () => ({ base: { result: 'pass', ms: 1000 }, head: { result: 'pass', ms: 1500 } })),
    { base: { result: 'pass', ms: 0 }, head: { result: 'pass', ms: 1500 } },
  ]);
  assert.deepEqual([six.over, six.slower, six.untimed, six.timed, six.ratio], [false, false, true, 6, 1.5]);
  assert.equal(outcome(six), 'untimed');
  // A test new on head has no base time to compare, and is not untimed.
  const fresh = verdict(Array.from({ length: PAIRS }, () => ({ base: { result: 'absent', ms: 0 }, head: { result: 'pass', ms: 100 } })));
  assert.deepEqual([fresh.untimed, outcome(fresh)], [false, 'new']);
  // Over the bar stays 'over', however many pairs timed.
  assert.equal(outcome(verdict([{ base: { result: 'pass', ms: 0 }, head: { result: 'fail', ms: 0 } }])), 'over');
});

test('the pairs a rerun prints are read back on the next rerun, by test', () => {
  const a = { base: { result: 'pass', error: '', ms: 1200.4 }, head: { result: 'fail', error: '4x input used 6.31x CPU; (x)', ms: 1800 } };
  const b = { base: { result: 'absent', error: '', ms: 0 }, head: { result: 'pass', error: '', ms: 900 } };
  assert.equal(pairLine(0, a), '  pair 1 (base first): head/base 1.50; base pass in 1200 ms; head fail in 1800 ms (4x input used 6.31x CPU; (x))');
  assert.equal(pairLine(1, b), '  pair 2 (head first): head/base -; base absent; head pass in 900 ms');
  const log = [
    '2026-12-20T19:24:02.1Z rerun-guard: measuring packages/text/raw-text-blocks.test.mjs: a backtick (census v2 F)',
    `2026-12-20T19:24:02.2Z ${pairLine(0, a)}`,
    `2026-12-20T19:24:02.3Z ${pairLine(1, b)}`,
    '2026-12-20T19:24:02.4Z   head failed 1 of 2 runs, base 0',
    `2026-12-20T19:24:02.5Z ${pairLine(2, a)}`,
    '2026-12-20T19:24:02.6Z rerun-guard: measuring scripts/cpu-budget.test.mjs: slice',
    `2026-12-20T19:24:02.7Z ${pairLine(0, b)}`,
  ].join('\n');
  const got = earlierPairs(log);
  assert.deepEqual([...got.keys()], ['packages/text/raw-text-blocks.test.mjs\0a backtick (census v2 F)', 'scripts/cpu-budget.test.mjs\0slice']);
  assert.deepEqual(got.get('packages/text/raw-text-blocks.test.mjs\0a backtick (census v2 F)'), [
    { base: { result: 'pass', ms: 1200 }, head: { result: 'fail', ms: 1800 } },
    { base: { result: 'absent', ms: 0 }, head: { result: 'pass', ms: 900 } },
  ]);
  assert.equal(got.get('scripts/cpu-budget.test.mjs\0slice').length, 1);
});

test('an annotation Actions writes between two pair lines does not end the test\'s pairs', () => {
  const p = { base: { result: 'pass', error: '', ms: 1000 }, head: { result: 'pass', error: '', ms: 1500 } };
  const log = [
    '2026-12-20T19:24:02.1Z rerun-guard: measuring packages/text/raw-text-blocks.test.mjs: a backtick (census v2 F)',
    ...[0, 1, 2, 3, 4, 5].map((i) => `2026-12-20T19:24:02.2Z ${pairLine(i, p)}`),
    '2026-12-20T19:24:02.3Z ##[error]rerun-guard: scripts/other.test.mjs: "x" did not run on head',
    '2026-12-20T19:24:02.4Z ##[warning]rerun-guard: a warning',
    `2026-12-20T19:24:02.5Z ${pairLine(6, p)}`,
    '2026-12-20T19:24:02.6Z   head failed 0 of 7 runs, base 0',
    `2026-12-20T19:24:02.7Z ${pairLine(7, p)}`,
  ].join('\n');
  const got = earlierPairs(log).get('packages/text/raw-text-blocks.test.mjs\0a backtick (census v2 F)');
  // Pair 7 is kept; the pair after a plain line is not this test's.
  assert.equal(got.length, 7);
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
    const slow = runTest(dir, { file: 'scripts/t.test.mjs', name: 'slow (census v2 F) #1 [a+b]' });
    assert.deepEqual([slow.result, slow.error], ['fail', '4x input used 7.00x CPU']);
    const fast = runTest(dir, { file: 'scripts/t.test.mjs', name: 'fast' });
    assert.deepEqual([fast.result, fast.error], ['pass', '']);
    // Each run's time is its duration_ms: the test's own, or the whole file's.
    for (const r of [slow, fast]) assert.ok(r.ms > 0 && r.ms < 60000, String(r.ms));
    assert.deepEqual(runTest(dir, { file: 'scripts/t.test.mjs', name: 'gone' }), { result: 'absent', error: '', ms: 0 });
    assert.deepEqual(runTest(dir, { file: 'scripts/none.test.mjs', name: 'fast' }), { result: 'absent', error: '', ms: 0 });
    const whole = runTest(dir, { file: 'scripts/t.test.mjs', name: 'scripts/t.test.mjs' });
    assert.equal(whole.result, 'fail');
    assert.ok(whole.ms > 0, String(whole.ms));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the earlier attempts are read through the API: the same job, failed, its log through the redirect, timing failures apart, earlier pairs pooled, a job that never started passed over', async () => {
  const seen = [];
  const rerunLog = [
    '2026-12-20T19:24:02.1Z rerun-guard: measuring packages/text/raw-text-blocks.test.mjs: a backtick in a raw text scales with the source length (census v2 F)',
    `2026-12-20T19:24:02.2Z ${pairLine(0, { base: { result: 'pass', ms: 1000 }, head: { result: 'pass', ms: 1500 } })}`,
  ].join('\n');
  const server = http.createServer((req, res) => {
    seen.push(`${req.url} ${req.headers.authorization ?? 'no token'}`);
    const steps = [{ name: 'Set up job' }];
    const jobs = { 1: [22, 'failure', steps], 2: [33, 'success', steps], 3: [44, 'failure', steps], 4: [55, 'cancelled', []] };
    const attempt = /\/attempts\/(\d+)\/jobs/.exec(req.url)?.[1];
    if (attempt) {
      const [id, conclusion, s] = jobs[attempt];
      res.end(JSON.stringify({ jobs: [{ id: 11, name: 'test 1/2', conclusion: 'success', steps }, { id, name: 'test 2/2', conclusion, steps: s }] }));
    } else if (/^\/repos\/o\/r\/actions\/jobs\/(22|44)\/logs$/.test(req.url)) res.writeHead(302, { location: `http://127.0.0.1:${server.address().port}/blob/${req.url.split('/')[6]}` }).end();
    else if (req.url === '/blob/22') res.end(LOG);
    else if (req.url === '/blob/44') res.end(rerunLog);
    // A job cancelled before it had a runner has no log: GitHub answers 404 BlobNotFound.
    else res.writeHead(404).end('BlobNotFound');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const timing = new Set(['packages/text/raw-text-blocks.test.mjs']);
    const got = await earlierTimingFailures({ apiUrl: `http://127.0.0.1:${server.address().port}`, repo: 'o/r', runId: 9, attempt: 5, job: 'test 2/2', token: 't0k', timing });
    assert.deepEqual(got.timing.map((t) => [t.attempt, t.file, t.error]), [[1, 'packages/text/raw-text-blocks.test.mjs', '4x input used 6.20x CPU: w0x <style>']]);
    assert.deepEqual(got.unrelated.map((t) => t.file), ['scripts/check-workflow.test.mjs', 'packages/mcp/broken.test.mjs']);
    assert.deepEqual([...got.pairs.entries()], [['packages/text/raw-text-blocks.test.mjs\0a backtick in a raw text scales with the source length (census v2 F)', [{ base: { result: 'pass', ms: 1000 }, head: { result: 'pass', ms: 1500 } }]]]);
    assert.deepEqual(got.idle, [4]);
    // Attempt 2 of the job passed and attempt 4's never started, so only the logs of 1 and 3 are read; the signed address gets no token.
    assert.deepEqual(seen.map((s) => s.replace(/\?.*? /, ' ')), [
      '/repos/o/r/actions/runs/9/attempts/1/jobs Bearer t0k',
      '/repos/o/r/actions/jobs/22/logs Bearer t0k',
      '/blob/22 no token',
      '/repos/o/r/actions/runs/9/attempts/2/jobs Bearer t0k',
      '/repos/o/r/actions/runs/9/attempts/3/jobs Bearer t0k',
      '/repos/o/r/actions/jobs/44/logs Bearer t0k',
      '/blob/44 no token',
      '/repos/o/r/actions/runs/9/attempts/4/jobs Bearer t0k',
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
  // Every ::error goes to stdout, in order with the pair lines.
  assert.match(blind.stdout, /^::error title=rerun-guard::attempt 2, .*cannot read what failed before\. It fails rather than pass unread/);
});
