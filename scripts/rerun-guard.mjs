// A rerun of the check does not turn a timing failure green by passing once more (decision 0024). The check
// workflow runs this in each test shard, before the tests. On a run's first attempt it prints one line and does
// nothing else. On a rerun (GITHUB_RUN_ATTEMPT 2 or more) it reads the logs of the same shard's earlier attempts
// through the Actions API, and lists the tests that failed there in a timing test file: one that imports
// scripts/lib/growth-ratio.mjs, cpu-budget.mjs, thread-cpu.mjs or cpu-reference.mjs, itself or through a helper
// module. None: it says so, and the rerun goes on as any rerun does. A runner crash, a browser timeout or a failed
// download is rerun as before.
// Else it measures each such test on both commits, as the fleet rule says ("a speed or growth test over its bar
// is measured on both SHAs, never rerun away"): base (the pull request's base, or the commit before the push) is
// checked out beside the tree and installed, and the test runs on base and on head in PAIRS pairs, back to back
// on this runner, the order alternating (inPairs from scripts/lib/growth-ratio.mjs, decision 0020). Each run
// is the test's own pass or fail at its own bar. The rerun fails when head fails more runs than base, or more
// than half of its runs. Base failing as often as head says the runner, not the change, is slow: the log shows
// it, and the rerun goes on.
// It never reruns a test away: a test it cannot find, a log it cannot read or a base it cannot install fails
// the rerun, saying why (Z8).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAIRS, inPairs } from './lib/growth-ratio.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The timing libraries: a test file that imports one, itself or through a helper module, is a timing test file. */
export const TIMING_LIBS = ['scripts/lib/growth-ratio.mjs', 'scripts/lib/cpu-budget.mjs', 'scripts/lib/thread-cpu.mjs', 'scripts/lib/cpu-reference.mjs'];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// TAP writes a # or \ in a test's name as \# or \\.
const unescapeTap = (s) => s.replace(/\\([\\#])/g, '$1');

/**
 * The tests a job log shows failing at the top level, as { file, name, error }: `file` is the test file from the
 * repo's root (from the failure's location), `name` the test's name, `error` the first line of its error.
 * A line of an Actions log starts with a timestamp, and may hold colour codes; both are dropped first.
 */
export function failedTests(log) {
  const lines = log.split(/\r?\n/).map((l) => l.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/, '').replace(/\x1b\[[0-9;]*m/g, ''));
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^not ok \d+ - (.*)$/.exec(lines[i]);
    // A TODO's failure is not a failure; an escaped \# in a name is no directive.
    if (!m || /(?<!\\)# (?:TODO|SKIP)\b/i.test(m[1])) continue;
    const name = unescapeTap(m[1]);
    let location = '';
    let error = '';
    for (let j = i + 1; j < lines.length && !/^(?:not )?ok \d+ |^# Subtest: /.test(lines[j]); j++) {
      const loc = /^ {2}location: '(.*)'$/.exec(lines[j]);
      if (loc) location = loc[1];
      const err = /^ {2}error: (.*)$/.exec(lines[j]);
      if (err && !error) error = /^[|>]-?$/.test(err[1]) ? (lines[j + 1] ?? '').trim() : err[1].replace(/^'(.*)'$/, '$1');
    }
    const file = repoTestFile(location) ?? repoTestFile(name);
    if (file) out.push({ file, name, error });
  }
  return out;
}

/** scripts/x.test.mjs or packages/<name>/x.test.mjs at the end of a path (and a :line:column), or null. */
function repoTestFile(where) {
  const m = /(?:^|\/)((?:scripts|packages\/[\w.-]+)\/[\w.-]+\.test\.mjs)(?::\d+:\d+)?$/.exec(where);
  return m ? m[1] : null;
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

/**
 * Whether head reads over the bar, from `pairs` [{ base, head }], each 'pass', 'fail' or 'absent' (base has no
 * such test). Head fails the rerun when it fails more runs than base, or more than half of its runs.
 */
export function verdict(pairs) {
  const count = (side, what) => pairs.filter((p) => p[side] === what).length;
  const headFails = count('head', 'fail');
  const baseFails = count('base', 'fail');
  const over = headFails > baseFails || headFails * 2 > pairs.length;
  return { over, headFails, baseFails, baseAbsent: count('base', 'absent') === pairs.length, runs: pairs.length };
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
 * Run one test on the tree at `dir`: 'pass', 'fail' or 'absent' (the file or the test is not there), and the
 * failure's first error line. A test named by its file (a file that failed as a whole) runs whole.
 */
export function runTest(dir, { file, name }) {
  if (!fs.existsSync(path.join(dir, file))) return { result: 'absent', error: '' };
  const whole = name === file || name.endsWith(`/${file}`);
  const args = ['--test', '--test-reporter=tap', ...(whole ? [] : [`--test-name-pattern=^${escape(name)}$`]), file];
  // A hung test stops here, after 15 minutes of the step's 40; it counts as a failed run.
  const r = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', env: childEnv(), maxBuffer: 256 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  const out = `${r.stdout ?? ''}`;
  if (whole) {
    const failed = failedTests(out);
    return r.status === 0 ? { result: 'pass', error: '' } : { result: 'fail', error: failed[0]?.error ?? r.error?.message ?? `exit ${r.status}` };
  }
  const lines = out.split('\n');
  const own = lines.findIndex((l) => {
    const m = /^(?:not )?ok \d+ - (.*)$/.exec(l);
    return m && unescapeTap(m[1]) === name;
  });
  if (own < 0) return r.error ? { result: 'fail', error: r.error.message } : { result: 'absent', error: '' };
  if (lines[own].startsWith('ok ')) return { result: 'pass', error: '' };
  const failed = failedTests(lines.slice(own).join('\n'));
  return { result: 'fail', error: failed[0]?.error ?? '' };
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

/** The tests that failed in the timing test files, in every earlier attempt of the job named `job`. */
export async function earlierTimingFailures({ apiUrl, repo, runId, attempt, job, token, timing }) {
  const found = new Map();
  const unrelated = [];
  for (let k = 1; k < attempt; k++) {
    const { jobs = [] } = await api(`${apiUrl}/repos/${repo}/actions/runs/${runId}/attempts/${k}/jobs?per_page=100`, token);
    const earlier = jobs.find((j) => j.name === job);
    if (!earlier || earlier.conclusion === 'success' || earlier.conclusion === 'skipped') continue;
    const log = await api(`${apiUrl}/repos/${repo}/actions/jobs/${earlier.id}/logs`, token, 'application/vnd.github.raw');
    for (const t of failedTests(log)) {
      const key = `${t.file}\0${t.name}`;
      if (!timing.has(t.file)) unrelated.push({ ...t, attempt: k });
      else if (!found.has(key)) found.set(key, { ...t, attempt: k });
    }
  }
  return { timing: [...found.values()], unrelated };
}

function git(args, cwd = root) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: childEnv() });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** The commit to measure against: `given` (the pull request's base, or the commit before a push) when this clone has it, else HEAD's first parent. */
export function baseCommit(given) {
  if (given && !/^0+$/.test(given) && git(['cat-file', '-e', `${given}^{commit}`]) !== null) return { sha: git(['rev-parse', given]), from: 'the pull request\'s base, or the commit before this push' };
  const parent = git(['rev-parse', 'HEAD^1']);
  return parent ? { sha: parent, from: 'the first parent of the commit under test' } : null;
}

const short = (sha) => sha.slice(0, 9);

async function main() {
  const attempt = Number(process.env.GITHUB_RUN_ATTEMPT || 1);
  const job = process.env.RERUN_GUARD_JOB;
  if (!(attempt > 1)) {
    console.log(`rerun-guard: attempt ${attempt} of this run, so there is no earlier failure to measure`);
    return 0;
  }
  const { GITHUB_API_URL: apiUrl = 'https://api.github.com', GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId, GITHUB_TOKEN: token } = process.env;
  if (!job || !repo || !runId || !token) {
    console.error('::error title=rerun-guard::attempt %d, but RERUN_GUARD_JOB, GITHUB_REPOSITORY, GITHUB_RUN_ID or GITHUB_TOKEN is not set, so this rerun cannot read what failed before. It fails rather than pass unread (decision 0024).', attempt);
    return 1;
  }
  let failures;
  try {
    failures = await earlierTimingFailures({ apiUrl, repo, runId, attempt, job, token, timing: timingFiles() });
  } catch (e) {
    console.error(`::error title=rerun-guard::cannot read the earlier attempts of "${job}": ${e.message}. Without them this rerun cannot tell a timing failure from any other, so it fails (decision 0024).`);
    return 1;
  }
  for (const t of failures.unrelated) console.log(`rerun-guard: attempt ${t.attempt} failed ${t.file}: ${t.name} — not a timing test, so a rerun is enough`);
  if (!failures.timing.length) {
    console.log(`rerun-guard: attempt ${attempt} of "${job}"; no timing test failed in attempts 1 to ${attempt - 1}, so this rerun runs as any rerun does`);
    return 0;
  }

  const base = baseCommit(process.env.RERUN_GUARD_BASE);
  const head = git(['rev-parse', 'HEAD']);
  console.log(`rerun-guard: attempt ${attempt} of "${job}". An earlier attempt failed ${failures.timing.length} timing test(s):`);
  for (const t of failures.timing) console.log(`    ${t.file}: ${t.name}\n      attempt ${t.attempt}: ${t.error}`);
  console.log(
    'A speed or growth test that read over its bar is measured on both commits, never rerun away (decision 0024):\n' +
      'one more pass proves nothing, since a test near its bar passes some runs and fails others. So each test runs on\n' +
      `base and on head, ${PAIRS} pairs back to back on this runner, the order alternating, and this rerun fails when head\n` +
      `fails more runs than base, or more than half of its ${PAIRS}.`,
  );
  if (!base || !head) {
    console.error('::error title=rerun-guard::cannot find the base commit or HEAD in this clone, so the timing tests cannot be measured on both; the rerun fails.');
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
      console.error(`::error title=rerun-guard::base ${short(base.sha)} could not be checked out, installed or built, so the timing tests cannot be measured on it; the rerun fails rather than pass unmeasured.`);
      return 1;
    }
    let red = 0;
    for (const t of failures.timing) {
      console.log(`\nrerun-guard: ${t.file}: ${t.name}`);
      const said = (r) => `${r.result}${r.error ? ` (${r.error})` : ''}`;
      const pairs = inPairs(() => runTest(dir, t), () => runTest(root, t), PAIRS, ({ first: b, second: h }, i) => {
        console.log(`  pair ${i + 1} (${i % 2 ? 'head first' : 'base first'}): base ${said(b)}; head ${said(h)}`);
      }).map(({ first: b, second: h }) => ({ base: b.result, head: h.result }));
      if (pairs.some((p) => p.head === 'absent')) {
        console.error(`::error title=rerun-guard::${t.file}: "${t.name}" did not run on head, so it cannot be measured; the rerun fails (Z8).`);
        red++;
        continue;
      }
      const v = verdict(pairs);
      const baseSays = v.baseAbsent ? 'base has no such test' : `base failed ${v.baseFails} of ${v.runs}`;
      if (v.over) {
        console.error(`::error title=rerun-guard::${t.file}: "${t.name}": head failed ${v.headFails} of ${v.runs} runs, ${baseSays}. Head reads over the bar on the same runner, so this rerun stays red: the change is slower here, not the runner. Measure the shape and fix the code; a rerun will measure again.`);
        red++;
      } else {
        console.log(`  head failed ${v.headFails} of ${v.runs} runs, ${baseSays}: head is no slower than base on this runner, so the earlier failure was the runner's.`);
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
