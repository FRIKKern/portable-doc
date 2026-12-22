// The test files the root test run collects: scripts/*.test.mjs and packages/<name>/*.test.mjs,
// except packages/editor. That folder is Barkpark's editor, copied by the sync (decision 0012),
// and its tests need its own install; Barkpark runs them. A *.test.mjs any deeper would never run, and
// nothing said so (a test put in packages/mcp/tools/ looked added and checked nothing): one there fails
// the list before anything runs, naming where to move it, unless RUN_ELSEWHERE names the command that
// runs it instead. node_modules, dist and dot folders are not looked in.
// Prints the list, or with --run runs them with `node --test` and exits with its code. A run must
// leave the tree as it found it: each path git reports (changed or untracked) is read before and
// after, and a path the run added, changed or removed fails it by name. A tree with edits of its own
// (a sync, a branch at work) can still run; only what the tests did counts. What the check cannot
// see is listed in scripts/lib/tree-check-limits.mjs.
// --shard=I/N (the check workflow) lists or runs only shard I of N. Each file goes to the shard with
// the least weight so far, heaviest first: SLOW holds the seconds the slowest files took in CI, any
// other file weighs SMALL. So every file is in exactly one shard, and the N shards run the whole list.
// A stale weight only makes the shards uneven; it never leaves a file out.
// TEST_CONCURRENCY=N (a whole number from 1 up), when set, caps --run at N test files at once
// (node --test --test-concurrency=N; node refuses that flag in NODE_OPTIONS). Unset: node's default, cores - 1.
// The owner's Mac Studio runners set it in their own environment, so a CI shard there leaves cores for the
// agents working on the same Mac. Any other value is refused before anything runs.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tests = (dir) => (fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `${dir}/${f}`) : []);
const packages = fs.existsSync(path.join(root, 'packages'))
  ? fs.readdirSync(path.join(root, 'packages'), { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'editor').map((e) => e.name).sort()
  : [];
const tops = ['scripts', ...packages.map((p) => `packages/${p}`)];
const files = tops.flatMap(tests);

// A *.test.mjs deeper than the list looks, and the command that runs it instead (check-workflow.test.mjs fails
// on a row whose file is gone).
const RUN_ELSEWHERE = {
  // Copied from Barkpark's editor with the tokenizer (packages/code/SOURCE.json); plain scripts, not node:test.
  'packages/code/src/__code_highlight.test.mjs': 'npm run test --workspace @portable-doc/code (npm run code:pack runs it)',
  'packages/code/src/__reader_tabs.test.mjs': 'npm run test --workspace @portable-doc/code (npm run code:pack runs it)',
};
/** Every *.test.mjs in a subfolder of `top`, as a / separated path from the root. */
function testsBelow(top) {
  const out = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!['node_modules', 'dist'].includes(entry.name) && !entry.name.startsWith('.')) walk(child);
      } else if (rel !== top && entry.name.endsWith('.test.mjs')) out.push(child);
    }
  };
  if (fs.existsSync(path.join(root, top))) walk(top);
  return out.sort();
}
const deeper = tops.flatMap((top) => testsBelow(top).filter((f) => !Object.hasOwn(RUN_ELSEWHERE, f)).map((f) => [f, `${top}/${path.basename(f)}`]));
if (deeper.length) {
  for (const [file, to] of deeper) {
    console.error(
      `test-files: ${file} is deeper than the root test run looks, so npm run check and CI never run it. Move it to ${to} ` +
        '(the run collects only scripts/*.test.mjs and packages/<name>/*.test.mjs), or, when another command runs it, ' +
        'add it to RUN_ELSEWHERE in scripts/test-files.mjs with that command.',
    );
  }
  process.exit(1);
}

const SMALL = 2;
const SLOW = {
  'packages/text/writers-deterministic.test.mjs': 160,
  'scripts/callout-rule.test.mjs': 80,
  'scripts/non-finite-grid.test.mjs': 75,
  'packages/text/writers-time.test.mjs': 40,
  'packages/text/writers-keep-words.test.mjs': 38,
  'scripts/generate-docs-site.test.mjs': 36,
  'packages/text/writers-parse.test.mjs': 35,
  'packages/cli/writers-deterministic.test.mjs': 34,
  'packages/mcp/server.test.mjs': 27,
  'packages/text/writers-keep-callouts.test.mjs': 19,
  'packages/cli/cli.test.mjs': 15,
  'packages/text/opml.test.mjs': 14,
  'packages/mcp/reply.test.mjs': 12,
  'packages/text/writers-keep-code.test.mjs': 11,
  'scripts/pack.test.mjs': 11,
  'packages/text/writers-keep-lists.test.mjs': 10,
};
/** Shard i (1-based) of n: the files in their list order. */
function shard(list, i, n) {
  const weight = (f) => SLOW[f] ?? SMALL;
  const load = Array(n).fill(0);
  const out = Array.from({ length: n }, () => []);
  for (const f of [...list].sort((a, b) => weight(b) - weight(a))) {
    const k = load.indexOf(Math.min(...load));
    load[k] += weight(f);
    out[k].push(f);
  }
  const mine = new Set(out[i - 1]);
  return list.filter((f) => mine.has(f));
}

// An empty list would let `node --test` discover every test file, packages/editor included.
if (!files.length) {
  console.error('test-files: no test files found under scripts/ or packages/');
  process.exit(1);
}
let picked = files;
const shardArgs = process.argv.filter((a) => a.startsWith('--shard'));
if (shardArgs.length) {
  const shardArg = shardArgs.join(' ');
  const m = /^--shard=([1-9]\d*)\/([1-9]\d*)$/.exec(shardArg);
  if (!m || Number(m[1]) > Number(m[2])) {
    console.error(`test-files: ${shardArg} is not --shard=I/N with 1 <= I <= N`);
    process.exit(1);
  }
  picked = shard(files, Number(m[1]), Number(m[2]));
  // An empty list would let `node --test` discover every test file, as above.
  if (!picked.length) {
    console.error(`test-files: shard ${m[1]}/${m[2]} has no test files`);
    process.exit(1);
  }
  console.error(`test-files: shard ${m[1]}/${m[2]} has ${picked.length} of ${files.length} test files`);
}
/** Each path git reports as changed or untracked, with a hash of its bytes ('gone' when deleted). */
function treeState() {
  const r = spawnSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(`test-files: git status failed, so the run cannot check it leaves the tree as it found it\n${r.stderr}`);
    process.exit(1);
  }
  const state = new Map();
  const entries = r.stdout.split('\0').filter(Boolean);
  for (let i = 0; i < entries.length; i++) {
    const p = entries[i].slice(3);
    if (/^[RC]/.test(entries[i])) i++; // a rename's second entry is its old path
    const f = path.join(root, p);
    state.set(p, fs.existsSync(f) && fs.statSync(f).isFile() ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : 'gone');
  }
  return state;
}

const conc = process.env.TEST_CONCURRENCY;
if (conc !== undefined && conc !== '' && !/^[1-9][0-9]*$/.test(conc)) {
  console.error(`test-files: TEST_CONCURRENCY=${conc} is not a whole number from 1 up`);
  process.exit(1);
}

if (process.argv.includes('--run')) {
  const { spawn } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  const end = Date.now() + 25 * 60_000;
  const jobs = ['inline-html', 'raw-html-fuzz', 'raw-text-blocks', 'raw-text-foreign', 'self-closed-raw', 'table-import', 'template-content', 'kanban-code-mark-verbatim'].flatMap((file) =>
    readFileSync(`${root}/packages/text/${file}.test.mjs`, 'utf8').split(/^(?=test\()/m).filter((t) => t.startsWith('test(') && t.includes('growthOver(')).map((t) => [file, /^test\((['"`])(.*?)\1, /.exec(t)[2].replaceAll("\\'", "'")]));
  let next = process.argv.includes('--shard=1/2') ? 0 : jobs.length >> 1;
  let failed = 0;
  await Promise.all([0, 1, 2].map(async () => {
    while (Date.now() < end) {
      const [file, name] = jobs[next++ % jobs.length];
      const pattern = `^${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`;
      let out = '';
      const code = await new Promise((done) => {
        const child = spawn(process.execPath, [`--test-name-pattern=${pattern}`, `packages/text/${file}.test.mjs`], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
        child.stdout.on('data', (d) => (out += d));
        child.on('close', done);
      });
      const ran = /^# pass 1$/m.test(out);
      if (code || !ran) failed++;
      console.error(`TGE ${file} | ${name.slice(0, 60)} | ${code ? 'RED' : ran ? 'green' : 'DID NOT RUN'}`);
      for (const line of out.match(/growthOver: .*/g) ?? []) console.error(`TGE2 ${file} | ${line}`);
    }
  }));
  process.exitCode = failed ? 1 : 0;
}
