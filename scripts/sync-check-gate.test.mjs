// The end of sync-from-barkpark.yml's merge job, from starting check.yml to merging, run as written in a real
// shell against a fake gh: it merges the sync PR only when check.yml's run at the pushed head succeeded, and on a
// red or unfinished run leaves the PR open with one note per head and fails. Nothing here reaches GitHub.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const text = fs.readFileSync(new URL('../.github/workflows/sync-from-barkpark.yml', import.meta.url), 'utf8');
const START = '# check.yml on the branch, started here with workflow_dispatch';
const lines = text.split('\n');
const from = lines.findIndex((l) => l.trim().startsWith(START));
const to = lines.findIndex((l, i) => i > from && l.trim() === 'fail "#$n is not merged after 5 tries"');
const indent = lines[from]?.match(/^ */)[0] ?? '';
const gate = lines.slice(from, to + 1).map((l) => l.slice(indent.length)).join('\n');

const HEAD = 'a'.repeat(40);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-gate-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// gh, from a state folder: runs (the run id a runs list returns, or empty), statuses (one "status conclusion" a poll,
// the last one repeated), comments (the PR's comment bodies as JSON), and merged (set by a merge).
fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
S=$FAKE_STATE
printf '%s\\n' "$*" >> "$S/calls"
jq_expr=; prev=
for a in "$@"; do [ "$prev" = --jq ] && jq_expr=$a; prev=$a; done
case "$1 $2" in
  'api repos/o/r/actions/workflows/check.yml/runs?'*)
    case "$2" in *"head_sha=$FAKE_HEAD&"*) ;; *) echo "fake gh: wrong head in $2" >&2; exit 9 ;; esac
    id=$(cat "$S/runs"); [ -f "$S/runs-after-dispatch" ] && [ -f "$S/dispatched" ] && id=$(cat "$S/runs-after-dispatch")
    if [ -n "$id" ]; then printf '{"workflow_runs":[{"id":%s}]}' "$id"; else printf '{"workflow_runs":[]}'; fi | jq -r "$jq_expr"; exit 0 ;;
  'api repos/o/r/actions/runs/'*)
    n=$(wc -l < "$S/polls" 2>/dev/null || echo 0); echo x >> "$S/polls"
    line=$(sed -n "$((n + 1))p" "$S/statuses"); [ -n "$line" ] || line=$(tail -n 1 "$S/statuses")
    set -- $line; c=null; [ "$2" = none ] || c="\\"$2\\""
    printf '{"status":"%s","conclusion":%s}' "$1" "$c" | jq -r "$jq_expr"; exit 0 ;;
  'workflow run') touch "$S/dispatched"; exit 0 ;;
  'pr view')
    case " $* " in
      *' --json comments '*) jq -r "$jq_expr" "$S/comments"; exit 0 ;;
      *' --json state '*) if [ -f "$S/merged" ]; then echo MERGED; else echo OPEN; fi; exit 0 ;;
    esac ;;
  'pr comment') exit 0 ;;
  'pr merge') case " $* " in *" --match-head-commit $FAKE_HEAD "*) touch "$S/merged"; exit 0 ;; esac ;;
esac
echo "fake gh: unexpected call: $*" >&2; exit 9
`, { mode: 0o755 });
fs.writeFileSync(path.join(dir, 'gate.bash'), `set -euo pipefail
fail() { echo "::error::$*"; exit 1; }
sleep() { :; }
GITHUB_REPOSITORY=o/r BRANCH=sync/barkpark n=7 head=${HEAD}
${gate}
`);

let k = 0;
function run({ runs = '', after: later, statuses, comments = [] }) {
  const state = path.join(dir, `state-${k++}`);
  fs.mkdirSync(state);
  fs.writeFileSync(path.join(state, 'runs'), runs);
  if (later !== undefined) fs.writeFileSync(path.join(state, 'runs-after-dispatch'), later);
  fs.writeFileSync(path.join(state, 'statuses'), `${statuses.join('\n')}\n`);
  fs.writeFileSync(path.join(state, 'comments'), JSON.stringify({ comments: comments.map((body) => ({ body })) }));
  fs.writeFileSync(path.join(state, 'calls'), '');
  const r = spawnSync('bash', [path.join(dir, 'gate.bash')], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, FAKE_STATE: state, FAKE_HEAD: HEAD, RUNNER_TEMP: state },
  });
  const calls = fs.readFileSync(path.join(state, 'calls'), 'utf8').trim().split('\n');
  const has = (re) => calls.some((c) => re.test(c));
  return { code: r.status, out: r.stdout + r.stderr, calls, dispatched: has(/^workflow run check\.yml --repo o\/r --ref sync\/barkpark$/), merged: has(/^pr merge /), noted: has(/^pr comment /), note: fs.existsSync(path.join(state, 'note.md')) ? fs.readFileSync(path.join(state, 'note.md'), 'utf8') : '' };
}

test('the gate is found in the workflow', () => {
  assert.ok(from > 0 && to > from, 'the check.yml block and the merge loop are in sync-from-barkpark.yml');
  assert.match(gate, /gh workflow run check\.yml/);
  assert.match(gate, /gh pr merge/);
});

test('no run at the head: it starts check.yml on the branch, waits, and merges at the head once it succeeds', () => {
  const r = run({ runs: '', after: '41', statuses: ['queued none', 'in_progress none', 'completed success'] });
  assert.equal(r.code, 0, r.out);
  assert.ok(r.dispatched, r.calls.join('\n'));
  assert.ok(r.merged);
  assert.ok(!r.noted);
  assert.match(r.out, /check\.yml run 41 at a{40}/);
  assert.match(r.out, /merged #7 at a{40} after check\.yml run 41/);
});

test('a run already at the head is waited for, not started again', () => {
  const r = run({ runs: '40', statuses: ['in_progress none', 'completed success'] });
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.dispatched);
  assert.ok(r.merged);
});

for (const conclusion of ['failure', 'cancelled', 'timed_out', 'skipped', 'neutral']) {
  test(`a run that ended ${conclusion} merges nothing: the PR stays open with a note naming the head, and the job fails`, () => {
    const r = run({ runs: '40', statuses: [`completed ${conclusion}`] });
    assert.equal(r.code, 1, r.out);
    assert.ok(!r.merged, r.calls.join('\n'));
    assert.ok(r.noted);
    assert.match(r.note, new RegExp(`^Not merged: \\[check\\]\\(https://github\\.com/o/r/actions/runs/40\\) on \`a{40}\` ended ${conclusion}\\.`));
    assert.match(r.out, new RegExp(`::error::check\\.yml run 40 on #7 at a{40} ended ${conclusion}; the PR stays open, not merged`));
  });
}

test('a red head already noted is not noted again; it still fails and merges nothing', () => {
  const r = run({ runs: '40', statuses: ['completed failure'], comments: [`Not merged: check on \`${HEAD}\` ended failure.`] });
  assert.equal(r.code, 1, r.out);
  assert.ok(!r.noted && !r.merged);
});

test('a run still going after the wait merges nothing and fails; the next sync run waits for the same run', () => {
  const r = run({ runs: '40', statuses: ['in_progress none'] });
  assert.equal(r.code, 1, r.out);
  assert.ok(!r.merged);
  assert.equal(r.calls.filter((c) => c.startsWith('api repos/o/r/actions/runs/40')).length, 90);
  assert.match(r.out, /is still running after 45 min; the PR stays open, not merged/);
});

test('a dispatch that never shows up as a run at the head fails before any merge', () => {
  const r = run({ runs: '', after: '', statuses: ['completed success'] });
  assert.equal(r.code, 1, r.out);
  assert.ok(r.dispatched && !r.merged);
  assert.match(r.out, /::error::check\.yml did not start on sync\/barkpark at a{40}/);
});

test('a status GitHub cannot read is not taken for green', () => {
  const r = run({ runs: '40', statuses: ['unread none'] });
  assert.equal(r.code, 1, r.out);
  assert.ok(!r.merged);
});
