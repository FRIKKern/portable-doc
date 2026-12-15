// housekeeping.yml commits onto the day's routine/<date> batch branch and opens a PR into it (decision 0017).
// Builder code (packages/mcp/tools/*.js, the import format files and what
// they import) runs when the MCP tool table and the import formats table are generated, so it must never run
// in a job that holds a write token: a job with any write permission runs no node, npm or npx and sets up no
// Node; every generator runs in a contents: read job, and a failing one fails the run. The push job takes
// exactly the files the generate job uploads, and every action is pinned to a commit. It runs once a day.
// It never pushes to main or merges, and its batch picking is dry-run here against a fake gh.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const text = fs.readFileSync(new URL('../.github/workflows/housekeeping.yml', import.meta.url), 'utf8');

/** { name: body } for each job under `jobs:`, comment lines left out. */
function jobs() {
  const lines = text.split('\n');
  const start = lines.indexOf('jobs:');
  assert.ok(start >= 0, 'housekeeping.yml has a top-level jobs: line');
  const out = {};
  let name = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) {
      name = m[1];
      out[name] = [];
    } else if (name && !/^\s*#/.test(line)) out[name].push(line);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('\n')]));
}

const writes = (body) => /:\s*write\b|write-all/.test(body);
const runsCode = (body) => /\b(node|npm|npx|bash|sh|python3?|make)\b|setup-node|\.\/|uses: \./.test(body);

test('the workflow grants nothing by default; each job names its own permissions', () => {
  assert.match(text, /^permissions: \{\}$/m);
  for (const [name, body] of Object.entries(jobs())) assert.match(body, /^ {4}permissions:/m, `${name} names its permissions`);
});

test('a job that can write runs no node, npm or npx and sets up no Node', () => {
  const all = jobs();
  const writers = Object.keys(all).filter((name) => writes(all[name]));
  assert.deepEqual(writers, ['push']);
  for (const name of writers) {
    assert.ok(!runsCode(all[name]), `${name} holds a write permission and runs repo code`);
    assert.ok(!/secrets\./.test(all[name]), `${name} reads a secret`);
    assert.ok(!/submodules:|lfs: true/.test(all[name]), `${name} checks out submodules or LFS files`);
  }
  assert.match(all.push, /path: \$\{\{ runner\.temp \}\}\//, 'the artifact is downloaded outside the checkout');
});

test('every generator runs in the read-only job, and a failing one fails it', () => {
  const { generate } = jobs();
  assert.match(generate, /^ {6}contents: read$/m);
  assert.ok(!writes(generate));
  for (const cmd of ['scripts/readme-timeline.mjs', 'scripts/generate-roadmap.mjs', 'scripts/generate-hero.mjs --milestones-only', 'scripts/generate-heatmap.mjs', 'scripts/check-docs.mjs --timeline-from-job', 'packages/mcp/readme.mjs', 'packages/cli/import-formats-readme.mjs', 'packages/cli/writers-readme.mjs', 'packages/cli/readme.mjs']) {
    assert.match(generate, new RegExp(`^ +node ${cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'), cmd);
  }
  assert.match(generate, /set -euo pipefail/);
  assert.ok(!/\|\|/.test(generate), 'no generator failure is swallowed');
  assert.ok(!/continue-on-error/.test(text));
  assert.match(generate, /persist-credentials: false/);
});

test('the push job takes exactly the files the generate job uploads', () => {
  const { generate, push } = jobs();
  const uploaded = generate.match(/path: \|\n((?: {12}\S+\n?)+)/)[1].trim().split(/\s+/).sort();
  const files = push.match(/FILES='([^']+)'/)[1].split(' ').sort();
  assert.deepEqual(files, uploaded);
  assert.match(push, /git add -- \$FILES/);
});

test('it runs only on the daily schedule', () => {
  const lines = text.split('\n');
  const start = lines.indexOf('on:');
  assert.ok(start >= 0, 'housekeeping.yml has a top-level on: line');
  const end = lines.findIndex((line, i) => i > start && /^\S/.test(line));
  const on = lines.slice(start + 1, end).filter((line) => line.trim() && !/^\s*#/.test(line));
  assert.deepEqual(on, ['  schedule:', "    - cron: '10 5 * * *'"]);
  assert.equal(text.split('\n').filter((line) => line === 'on:').length, 1, 'one on: block');
});

test('every action is pinned to a commit', () => {
  const uses = [...text.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 4);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
});

test('the push job lands on a bot branch and a PR into the day\'s batch, never on main, and never merges', () => {
  const { push } = jobs();
  assert.match(push, /^ {4}permissions:\n {6}contents: write\n {6}pull-requests: write\n {4}steps:$/m);
  assert.match(push, /^ +BATCH="routine\/\$DATE"$/m);
  assert.match(push, /^ +BOT="bot\/housekeeping-\$DATE"$/m);
  const pushes = [...push.matchAll(/git push\b.*/g)].map((m) => m[0]);
  assert.deepEqual(pushes, ['git push -q --force origin "HEAD:refs/heads/$BOT"']);
  assert.match(push, /gh pr create --repo "\$GITHUB_REPOSITORY" --head "\$BOT" --base "\$BATCH" --label routine/);
  assert.doesNotMatch(push, /gh pr merge|HEAD:main|refs\/heads\/main|--auto/);
  // The batch PR into main is the routine's to open, with the owner's token: this job opens PRs into the batch only.
  assert.deepEqual([...push.matchAll(/gh pr create .*?--base (\S+)/g)].map((m) => m[1]), ['"$BATCH"']);
});

test('no commit skips CI: the refresh can be the batch\'s head commit, and the batch\'s check must run on it', () => {
  const code = text.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
  assert.doesNotMatch(code, /\[skip ci\]|\[ci skip\]|\[no ci\]|\[skip actions\]|\[actions skip\]|skip-checks/i);
  assert.match(jobs().push, /git commit -q -m 'chore: refresh README timeline, roadmap and heatmap'$/m);
});

// The function bodies, as written in the workflow, run in a real shell against a gh that answers from a table.
function shellFunctions() {
  const { push } = jobs();
  const grab = (name) => {
    const m = push.match(new RegExp(`^( +)${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\1\\}$`, 'm'));
    assert.ok(m, `${name}() is in the push job`);
    return m[0].replace(new RegExp(`^${m[1]}`, 'gm'), '');
  };
  return `${grab('ref_sha')}\n${grab('pick_batch')}\n`;
}

const FAKE_GH = `#!/usr/bin/env bash
# gh, answering from FAKE_BRANCHES (names) and FAKE_PRS (lines "head state cross"); every call is logged.
printf '%s\\n' "$*" >> "$FAKE_LOG"
[ -n "$FAKE_DOWN" ] && { echo 'gh: Server Error (HTTP 502)' >&2; exit 1; }
jq_expr=; prev=
for a in "$@"; do [ "$prev" = --jq ] && jq_expr=$a; prev=$a; done
if [ "$1" = api ] && [[ "$2" == repos/o/r/git/ref/heads/* ]] && [ "$#" = 4 ]; then
  b=\${2#repos/o/r/git/ref/heads/}
  for x in $FAKE_BRANCHES; do
    [ "$x" = "$b" ] && { printf '{"object":{"sha":"%040d"}}' 7 | jq -r "$jq_expr"; exit 0; }
  done
  echo 'gh: Not Found (HTTP 404)' >&2; exit 1
fi
if [ "$1 $2" = 'pr list' ]; then
  head=; prev=
  for a in "$@"; do [ "$prev" = --head ] && head=$a; prev=$a; done
  printf '%s\\n' "$FAKE_PRS" | awk -v h="$head" '$1 == h { printf "%s{\\"state\\":\\"%s\\",\\"isCrossRepository\\":%s}", (n++ ? "," : "["), $2, $3 } END { if (!n) printf "["; print "]" }' | jq -r "$jq_expr"
  exit 0
fi
echo "fake gh: unexpected call: $*" >&2; exit 9
`;

test('pick_batch, dry-run against a fake gh: yesterday\'s batch while its PR into main has not merged, else today\'s', (t) => {
  const bash = spawnSync('bash', ['-c', 'command -v jq'], { encoding: 'utf8' });
  assert.equal(bash.status, 0, 'this test needs bash and jq, as the workflow\'s runner has');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-batch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'gh'), FAKE_GH, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'fns.bash'), shellFunctions());
  const log = path.join(dir, 'calls.log');
  const pick = (branches, prs = [], down = '') => {
    fs.writeFileSync(log, '');
    const r = spawnSync('bash', ['-c', 'set -euo pipefail; . "$0"; pick_batch 2026-12-11 2026-12-10', path.join(dir, 'fns.bash')], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FAKE_LOG: log, FAKE_BRANCHES: branches.join(' '), FAKE_PRS: prs.join('\n'), FAKE_DOWN: down },
    });
    return { code: r.status, out: r.stdout.trim(), err: r.stderr, calls: fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) };
  };
  const Y = 'routine/2026-12-10';
  const cases = [
    ['yesterday\'s batch with its PR open', [Y], [`${Y} OPEN false`], '2026-12-10'],
    ['yesterday\'s batch with no PR yet', [Y], [], '2026-12-10'],
    ['yesterday\'s batch, its PR merged', [Y], [`${Y} MERGED false`], '2026-12-11'],
    ['yesterday\'s batch, merged once and open again', [Y], [`${Y} MERGED false`, `${Y} OPEN false`], '2026-12-10'],
    ['yesterday\'s batch, its PR closed without merging', [Y], [`${Y} CLOSED false`], '2026-12-10'],
    ['no batch yesterday', ['routine/2026-12-11'], [], '2026-12-11'],
    ['no batch at all', [], [], '2026-12-11'],
    ['only a fork\'s PR from routine/<yesterday> merged', [Y], [`${Y} MERGED true`], '2026-12-10'],
    ['a fork\'s open PR does not hold back a merged batch', [Y], [`${Y} MERGED false`, `${Y} OPEN true`], '2026-12-11'],
    ['another day\'s merged PR does not count', [Y], ['routine/2026-12-09 MERGED false'], '2026-12-10'],
  ];
  for (const [what, branches, prs, want] of cases) {
    const r = pick(branches, prs);
    assert.equal(r.code, 0, `${what}: ${r.err}`);
    assert.equal(r.out, want, what);
    // It only reads: one branch lookup, and a PR list when the branch is there.
    for (const call of r.calls) assert.match(call, /^api repos\/o\/r\/git\/ref\/heads\/routine\/2026-12-10 --jq \.object\.sha$|^pr list --repo o\/r --head routine\/2026-12-10 --base main --state all /, `${what}: ${call}`);
  }
  const down = pick([Y], [], '1');
  assert.notEqual(down.code, 0, 'GitHub down is not a missing branch');
  assert.equal(down.out, '');
  assert.match(down.err, /::error::cannot read branch routine\/2026-12-10: gh: Server Error \(HTTP 502\)/);
});
