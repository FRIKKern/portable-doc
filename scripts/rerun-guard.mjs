// A rerun of the check does not turn a timing failure green by passing once more (decision 0024). The check
// workflow runs this in each test shard, before the tests. On a run's first attempt it prints one line and does
// nothing else. On a rerun (GITHUB_RUN_ATTEMPT 2 or more) it reads the logs of the same shard's earlier attempts
// through the Actions API, and lists the tests that failed there in a timing test file: one that imports
// scripts/lib/growth-ratio.mjs, cpu-budget.mjs, thread-cpu.mjs or cpu-reference.mjs, itself or through a helper
// module. None: it says so, and the rerun goes on as any rerun does. A runner crash, a browser timeout or a failed
// download is rerun as before. An earlier attempt whose job never started a step (cancelled before it had a
// runner) ran no test and has no log: it is passed over.
// Else it measures each such test on both commits, as the fleet rule says ("a speed or growth test over its bar
// is measured on both SHAs, never rerun away"): base (the pull request's base, the commit before the push, or
// origin/main for a dispatched run) is checked out beside the tree and installed, and the test runs on base and on
// head in PAIRS pairs, back to back on this runner, the order alternating (inPairs from
// scripts/lib/growth-ratio.mjs, decision 0020). Each run gives the test's own pass or fail at its own bar, and the
// time it took (node's duration_ms). The rerun fails when head fails more runs than base, or more than half of its
// runs; or when head's time over base's, the median over the pairs, is SLOWER or more: a constant slowdown reads
// the same growth ratio and passes every bar, so only the time shows it. A rerun of a red guard adds its pairs to
// the ones the earlier reruns printed, so the verdict reads them all and another rerun cannot dilute it away.
// It never passes unmeasured: a test it cannot find, a log it cannot read, a base it cannot install, or a test on
// both commits with fewer than PAIRS pairs timed on both fails the rerun, saying why (Z8). Every line it prints goes
// to stdout, the ::error lines too, so they keep their order with the pair lines the next rerun reads back.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAIRS, inPairs } from './lib/growth-ratio.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The timing libraries: a test file that imports one, itself or through a helper module, is a timing test file. */
export const TIMING_LIBS = ['scripts/lib/growth-ratio.mjs', 'scripts/lib/cpu-budget.mjs', 'scripts/lib/thread-cpu.mjs', 'scripts/lib/cpu-reference.mjs'];
/** Head's time over base's, the median over the pairs, from which the rerun fails (decision 0024). */
export const SLOWER = 1.2;
/** From here to SLOWER the rerun goes on with a warning that names the test. */
export const WARN = 1.1;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// TAP writes a # or \ in a test's name as \# or \\.
const unescapeTap = (s) => s.replace(/\\([\\#])/g, '$1');
/** A log's lines without the timestamp an Actions log puts first, or colour codes. */
const logLines = (log) => log.split(/\r?\n/).map((l) => l.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/, '').replace(/\x1b\[[0-9;]*m/g, ''));
const TOP = /^(?:not )?ok \d+ |^# Subtest: /;

/**
 * The tests a job log shows failing at the top level, as { file, name, error }: `file` is the test file from the
 * repo's root (from the failure's location), `name` the test's name, `error` the first line of its error.
 */
export function failedTests(log) {
  const lines = logLines(log);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^not ok \d+ - (.*)$/.exec(lines[i]);
    // A TODO's failure is not a failure; an escaped \# in a name is no directive.
    if (!m || /(?<!\\)# (?:TODO|SKIP)\b/i.test(m[1])) continue;
    const name = unescapeTap(m[1]);
    const { location, error } = block(lines, i);
    const file = repoTestFile(location) ?? repoTestFile(name);
    if (file) out.push({ file, name, error });
  }
  return out;
}

/** The location, first error line and duration_ms in the TAP block under the top-level line `i`. */
function block(lines, i) {
  let location = '';
  let error = '';
  let ms = 0;
  for (let j = i + 1; j < lines.length && !TOP.test(lines[j]); j++) {
    const loc = /^ {2}location: '(.*)'$/.exec(lines[j]);
    if (loc) location = loc[1];
    const err = /^ {2}error: (.*)$/.exec(lines[j]);
    if (err && !error) error = /^[|>]-?$/.test(err[1]) ? (lines[j + 1] ?? '').trim() : err[1].replace(/^'(.*)'$/, '$1');
    const took = /^ {2}duration_ms: ([\d.]+)$/.exec(lines[j]);
    if (took) ms = Number(took[1]);
  }
  return { location, error, ms };
}

/** scripts/x.test.mjs or packages/<name>/x.test.mjs at the end of a path (and a :line:column), or null. */
function repoTestFile(where) {
  const m = /(?:^|\/)((?:scripts|packages\/[\w.-]+)\/[\w.-]+\.test\.mjs)(?::\d+:\d+)?$/.exec(where);
  return m ? m[1] : null;
}

/** One measured pair as the log prints it, and reads it back on the next rerun (earlierPairs). */
export function pairLine(i, { base, head }) {
  const said = (r) => `${r.result}${r.ms > 0 ? ` in ${Math.round(r.ms)} ms` : ''}${r.error ? ` (${r.error})` : ''}`;
  const ratio = base.ms > 0 && head.ms > 0 ? (head.ms / base.ms).toFixed(2) : '-';
  return `  pair ${i + 1} (${i % 2 ? 'head first' : 'base first'}): head/base ${ratio}; base ${said(base)}; head ${said(head)}`;
}

/**
 * The pairs an earlier rerun's guard measured and printed, by test: Map of "file\0name" to [{ base, head }],
 * each side { result, ms }.
 */
export function earlierPairs(log) {
  const out = new Map();
  let key = null;
  for (const line of logLines(log)) {
    const test = /^rerun-guard: measuring ((?:scripts|packages\/[\w.-]+)\/[\w.-]+\.test\.mjs): (.*)$/.exec(line);
    if (test) {
      key = `${test[1]}\0${test[2]}`;
      if (!out.has(key)) out.set(key, []);
      continue;
    }
    const m = /^ {2}pair \d+ \((?:base|head) first\): head\/base \S+; base (pass|fail|absent)(?: in (\d+) ms)?(?: \(.*?\))?; head (pass|fail|absent)(?: in (\d+) ms)?/.exec(line);
    if (m && key) out.get(key).push({ base: { result: m[1], ms: Number(m[2] ?? 0) }, head: { result: m[3], ms: Number(m[4] ?? 0) } });
    // An annotation Actions writes into the log between two pair lines does not end the test's pairs.
    else if (!/^ {2}pair |^(?:##\[(?:error|warning)\]|::(?:error|warning)\b)/.test(line)) key = null;
  }
  return out;
}

/**
 * The repo's files under scripts/ and packages/<name>/ (not packages/editor, installed modules, build output or
 * dot folders) that import a timing library, themselves or through other such files, the libraries included.
 */
export function timingFiles(base = root) {
  const imports = new Map();
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!['node_modules', 'dist'].includes(entry.name) && !entry.name.startsWith('.') && child !== 'packages/editor') walk(child);
      } else if (/\.m?js$/.test(entry.name)) {
        const text = fs.readFileSync(path.join(base, child), 'utf8');
        const specs = [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.\.?\/[^'"]+)['"]/g)].map((m) => path.posix.normalize(path.posix.join(rel, m[1])));
        imports.set(child, specs);
      }
    }
  };
  for (const top of ['scripts', 'packages']) if (fs.existsSync(path.join(base, top))) walk(top);
  const timing = new Set(TIMING_LIBS);
  for (let grew = true; grew;) {
    grew = false;
    for (const [file, specs] of imports) {
      if (!timing.has(file) && specs.some((s) => timing.has(s))) {
        timing.add(file);
        grew = true;
      }
    }
  }
  return timing;
}

const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * The verdict over `pairs` [{ base, head }], each side { result: 'pass' | 'fail' | 'absent', ms }. `over`: head
 * fails more runs than base, or more than half of its own. `slower`: in at least PAIRS pairs that both timed,
 * head's time over base's has a median of SLOWER or more. `untimed`: the test is on base, but fewer than PAIRS pairs
 * timed on both, so its speed is unmeasured (Z8). `ratio` is that median (null with no timed pair), `low` and
 * `high` the smallest and largest pair's.
 */
export function verdict(pairs) {
  const count = (side, what) => pairs.filter((p) => p[side].result === what).length;
  const headFails = count('head', 'fail');
  const baseFails = count('base', 'fail');
  const ratios = pairs.filter((p) => p.base.ms > 0 && p.head.ms > 0).map((p) => p.head.ms / p.base.ms);
  const ratio = ratios.length ? median(ratios) : null;
  const baseAbsent = count('base', 'absent') === pairs.length;
  return {
    over: headFails > baseFails || headFails * 2 > pairs.length,
    slower: ratios.length >= PAIRS && ratio >= SLOWER,
    untimed: !baseAbsent && ratios.length < PAIRS,
    headFails,
    baseFails,
    baseAbsent,
    runs: pairs.length,
    timed: ratios.length,
    ratio,
    low: ratios.length ? Math.min(...ratios) : null,
    high: ratios.length ? Math.max(...ratios) : null,
  };
}

/**
 * What a verdict means for the rerun, in order: 'over' (red), 'untimed' (red, Z8: on base but fewer than PAIRS
 * pairs timed on both), 'slower' (red), 'warn' (goes on with a warning: WARN to SLOWER), 'same' (under WARN),
 * 'new' (not on base, so not compared for speed).
 */
export function outcome(v) {
  if (v.over) return 'over';
  if (v.untimed) return 'untimed';
  if (v.slower) return 'slower';
  if (v.ratio === null) return 'new';
  return v.ratio >= WARN ? 'warn' : 'same';
}

/**
 * The child's environment: this process's, less the API token (the test code never needs it) and
 * NODE_TEST_CONTEXT, which would make a `node --test` started under another one report to it instead of printing TAP.
 */
function childEnv() {
  const { GITHUB_TOKEN, GH_TOKEN, NODE_TEST_CONTEXT, ...env } = process.env;
  return env;
}

/**
 * Run one test on the tree at `dir`: { result: 'pass' | 'fail' | 'absent' (the file or the test is not there),
 * error: the failure's first line, ms: its duration_ms }. A test named by its file (a file that failed as a whole)
 * runs whole, and its ms is the whole run's.
 */
export function runTest(dir, { file, name }) {
  if (!fs.existsSync(path.join(dir, file))) return { result: 'absent', error: '', ms: 0 };
  const whole = name === file || name.endsWith(`/${file}`);
  const args = ['--test', '--test-reporter=tap', ...(whole ? [] : [`--test-name-pattern=^${escape(name)}$`]), file];
  // A hung test stops here, after 15 minutes of the step's 40; it counts as a failed run.
  const r = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', env: childEnv(), maxBuffer: 256 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  const out = `${r.stdout ?? ''}`;
  if (whole) {
    const ms = Number(/^# duration_ms ([\d.]+)$/m.exec(out)?.[1] ?? 0);
    const failed = failedTests(out);
    return r.status === 0 ? { result: 'pass', error: '', ms } : { result: 'fail', error: failed[0]?.error ?? r.error?.message ?? `exit ${r.status}`, ms };
  }
  const lines = out.split('\n');
  const own = lines.findIndex((l) => {
    const m = /^(?:not )?ok \d+ - (.*)$/.exec(l);
    return m && unescapeTap(m[1]) === name;
  });
  if (own < 0) return r.error ? { result: 'fail', error: r.error.message, ms: 0 } : { result: 'absent', error: '', ms: 0 };
  const { error, ms } = block(lines, own);
  return lines[own].startsWith('ok ') ? { result: 'pass', error: '', ms } : { result: 'fail', error, ms };
}

async function api(url, token, accept = 'application/vnd.github+json') {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'manual', headers: { Authorization: `Bearer ${token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' } });
      // A job's log answers with a redirect to a signed address; that address takes no token.
      if (res.type === 'opaqueredirect') last = 'a redirect with no address';
      else if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        const blob = await fetch(res.headers.get('location'));
        if (blob.ok) return blob.text();
        last = `${blob.status} from the log's download address`;
      } else if (res.ok) return accept.includes('json') ? res.json() : res.text();
      else last = `${res.status} ${await res.text().catch(() => '')}`.slice(0, 300);
    } catch (e) {
      last = e.message;
    }
  }
  throw new Error(`${url}: ${last}`);
}

/**
 * What the earlier attempts of the job named `job` left: `timing`, the tests that failed in timing test files;
 * `unrelated`, the other failed tests; `pairs`, the pairs earlier reruns measured (earlierPairs); `idle`, the
 * attempts whose job started no step, so ran no test and left no log.
 */
export async function earlierTimingFailures({ apiUrl, repo, runId, attempt, job, token, timing }) {
  const found = new Map();
  const unrelated = [];
  const pairs = new Map();
  const idle = [];
  for (let k = 1; k < attempt; k++) {
    const { jobs = [] } = await api(`${apiUrl}/repos/${repo}/actions/runs/${runId}/attempts/${k}/jobs?per_page=100`, token);
    const earlier = jobs.find((j) => j.name === job);
    if (!earlier || earlier.conclusion === 'success' || earlier.conclusion === 'skipped') continue;
    if (!earlier.steps?.length) {
      idle.push(k);
      continue;
    }
    const log = await api(`${apiUrl}/repos/${repo}/actions/jobs/${earlier.id}/logs`, token, 'application/vnd.github.raw');
    for (const t of failedTests(log)) {
      const key = `${t.file}\0${t.name}`;
      if (!timing.has(t.file)) unrelated.push({ ...t, attempt: k });
      else if (!found.has(key)) found.set(key, { ...t, attempt: k });
    }
    for (const [key, list] of earlierPairs(log)) pairs.set(key, [...(pairs.get(key) ?? []), ...list]);
  }
  return { timing: [...found.values()], unrelated, pairs, idle };
}

function git(args, cwd = root) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: childEnv() });
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * The commit to measure against: `given` (the pull request's base, or the commit before a push) when this clone
 * has it; origin/main for a dispatched run (the sync's branch, whose parent may be an earlier sync); else HEAD's
 * first parent.
 */
export function baseCommit(given, event) {
  const has = (ref) => ref && !/^0+$/.test(ref) && git(['cat-file', '-e', `${ref}^{commit}`]) !== null;
  if (has(given)) return { sha: git(['rev-parse', given]), from: 'the pull request\'s base, or the commit before this push' };
  if (event === 'workflow_dispatch' && has('origin/main')) return { sha: git(['rev-parse', 'origin/main']), from: 'origin/main, for a dispatched run' };
  const parent = git(['rev-parse', 'HEAD^1']);
  return parent ? { sha: parent, from: 'the first parent of the commit under test' } : null;
}

const short = (sha) => sha.slice(0, 9);
const x = (n) => `${n.toFixed(2)}x`;

async function main() {
  const attempt = Number(process.env.GITHUB_RUN_ATTEMPT || 1);
  const job = process.env.RERUN_GUARD_JOB;
  if (!(attempt > 1)) {
    console.log(`rerun-guard: attempt ${attempt} of this run, so there is no earlier failure to measure`);
    return 0;
  }
  const { GITHUB_API_URL: apiUrl = 'https://api.github.com', GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId, GITHUB_TOKEN: token } = process.env;
  if (!job || !repo || !runId || !token) {
    console.log('::error title=rerun-guard::attempt %d, but RERUN_GUARD_JOB, GITHUB_REPOSITORY, GITHUB_RUN_ID or GITHUB_TOKEN is not set, so this rerun cannot read what failed before. It fails rather than pass unread (decision 0024).', attempt);
    return 1;
  }
  let failures;
  try {
    failures = await earlierTimingFailures({ apiUrl, repo, runId, attempt, job, token, timing: timingFiles() });
  } catch (e) {
    console.log(`::error title=rerun-guard::cannot read the earlier attempts of "${job}": ${e.message}. Without them this rerun cannot tell a timing failure from any other, so it fails (decision 0024).`);
    return 1;
  }
  for (const k of failures.idle) console.log(`rerun-guard: attempt ${k} of "${job}" never started a step (cancelled before it had a runner), so it ran no test and has no log to read`);
  for (const t of failures.unrelated) console.log(`rerun-guard: attempt ${t.attempt} failed ${t.file}: ${t.name} — not a timing test, so a rerun is enough`);
  if (!failures.timing.length) {
    console.log(`rerun-guard: attempt ${attempt} of "${job}"; no timing test failed in attempts 1 to ${attempt - 1}, so this rerun runs as any rerun does`);
    return 0;
  }

  const base = baseCommit(process.env.RERUN_GUARD_BASE, process.env.GITHUB_EVENT_NAME);
  const head = git(['rev-parse', 'HEAD']);
  console.log(`rerun-guard: attempt ${attempt} of "${job}". An earlier attempt failed ${failures.timing.length} timing test(s):`);
  for (const t of failures.timing) console.log(`    ${t.file}: ${t.name}\n      attempt ${t.attempt}: ${t.error}`);
  console.log(
    'A speed or growth test that read over its bar is measured on both commits, never rerun away (decision 0024):\n' +
      'one more pass proves nothing, since a test near its bar passes some runs and fails others. So each test runs on\n' +
      `base and on head, ${PAIRS} pairs back to back on this runner, the order alternating. This rerun fails when head\n` +
      `fails more runs than base, or more than half of them, or when head's time over base's (median over the pairs)\n` +
      `is ${SLOWER}x or more. Pairs an earlier rerun measured count too.`,
  );
  if (!base || !head) {
    console.log('::error title=rerun-guard::cannot find the base commit or HEAD in this clone, so the timing tests cannot be measured on both; the rerun fails.');
    return 1;
  }
  console.log(`  base ${short(base.sha)} (${base.from})\n  head ${short(head)}`);

  const dir = path.join(process.env.RUNNER_TEMP || fs.mkdtempSync(path.join(root, '..', 'rerun-guard-')), 'rerun-guard-base');
  const step = (what, cmd, args, cwd) => {
    console.log(`rerun-guard: ${what}`);
    const r = spawnSync(cmd, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'], env: childEnv() });
    return r.status === 0;
  };
  try {
    if (!step(`checking out base ${short(base.sha)} beside the tree`, 'git', ['worktree', 'add', '--detach', '--force', dir, base.sha], root)
      || !step('installing base (npm ci)', 'npm', ['ci', '--no-audit', '--no-fund'], dir)
      || !step('building base\'s React package, as the shard did for head (npm run react:build)', 'npm', ['run', 'react:build'], dir)) {
      console.log(`::error title=rerun-guard::base ${short(base.sha)} could not be checked out, installed or built, so the timing tests cannot be measured on it; the rerun fails rather than pass unmeasured.`);
      return 1;
    }
    let red = 0;
    for (const t of failures.timing) {
      const key = `${t.file}\0${t.name}`;
      const before = failures.pairs.get(key) ?? [];
      console.log(`\nrerun-guard: measuring ${t.file}: ${t.name}`);
      const now = inPairs(() => runTest(dir, t), () => runTest(root, t), PAIRS, ({ first, second }, i) => console.log(pairLine(i, { base: first, head: second })))
        .map(({ first, second }) => ({ base: first, head: second }));
      if (now.some((p) => p.head.result === 'absent')) {
        console.log(`::error title=rerun-guard::${t.file}: "${t.name}" did not run on head, so it cannot be measured; the rerun fails (Z8).`);
        red++;
        continue;
      }
      if (before.length) console.log(`  with the ${before.length} pairs earlier reruns measured, ${before.length + now.length} in all:`);
      const v = verdict([...before, ...now]);
      const fails = `head failed ${v.headFails} of ${v.runs} runs, ${v.baseAbsent ? 'base has no such test' : `base ${v.baseFails}`}`;
      const time = v.ratio === null ? 'no pair timed on both, so the two cannot be compared for speed' : `head took ${x(v.ratio)} base's time (median of ${v.timed} pairs, ${x(v.low)} to ${x(v.high)})`;
      const what = `${t.file}: "${t.name}"`;
      const said = outcome(v);
      if (said === 'over') {
        console.log(`::error title=rerun-guard::${what}: ${fails}; ${time}. Head reads over the bar on the same runner, so this rerun stays red: the change is slower here, not the runner. Measure the shape and fix the code.`);
        red++;
      } else if (said === 'untimed') {
        console.log(`::error title=rerun-guard::${what}: ${fails}; ${time}. Only ${v.timed} of ${v.runs} pairs timed on both base and head, fewer than the ${PAIRS} a speed verdict needs, so head's speed is unmeasured and the rerun fails rather than pass unmeasured (Z8).`);
        red++;
      } else if (said === 'slower') {
        console.log(`::error title=rerun-guard::${what}: ${fails}, but ${time}, ${SLOWER}x or more. A constant slowdown keeps a growth ratio under its bar, so only the time shows it: this rerun stays red. Measure the change and fix the code.`);
        red++;
      } else if (said === 'warn') {
        console.log(`::warning title=rerun-guard::${what}: ${fails}; ${time}, under the ${SLOWER}x line but over ${WARN}x. The rerun goes on; look at this test's time before merging.`);
      } else if (said === 'same') {
        console.log(`  ${fails}; ${time}, under ${WARN}x: head is no slower than base on this runner, so the earlier failure was the runner's.`);
      } else {
        console.log(`  ${fails}; ${time}. A test new on head is not compared for speed, and head passed its bar no less often than base.`);
      }
    }
    if (red) return 1;
    console.log('\nrerun-guard: every timing test read no worse on head than on base; the rerun goes on to the tests');
    return 0;
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: root });
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main();
