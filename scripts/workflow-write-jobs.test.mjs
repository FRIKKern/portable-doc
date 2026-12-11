// No workflow runs code from this repo in a job whose token can write to it. Builder code (packages/,
// unguarded scripts, every test file) runs under npm ci, npm run check and the generators, so those run in
// contents: read jobs, and a job that can push, merge or dispatch runs no node, npm, npx, python, make or
// shell script, and sets up no Node. A job without its own permissions takes the workflow's.
// id-token: write is left out on purpose: the release publish jobs hold it behind an environment gate, and
// run only npm from the registry on a tarball whose sha256 the owner approved; they hold no repo write.
// The sync workflow also stores no token in .git/config and pins every action to a commit.
// housekeeping-workflow.test.mjs checks the housekeeping workflow in more detail.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const dir = new URL('../.github/workflows/', import.meta.url);
const workflows = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
const read = (f) => fs.readFileSync(new URL(f, dir), 'utf8');

/** The lines of the top-level `name:` block (the line itself and the indented lines under it). */
function topBlock(text, name) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => l.startsWith(`${name}:`));
  if (i < 0) return '';
  const out = [lines[i]];
  for (const l of lines.slice(i + 1)) {
    if (/^\S/.test(l)) break;
    out.push(l);
  }
  return out.join('\n');
}

/** { name: body } for each job under `jobs:`, comment lines left out. */
function jobs(text) {
  const out = {};
  let name = null;
  for (const line of topBlock(text, 'jobs').split('\n').slice(1)) {
    const m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) {
      name = m[1];
      out[name] = [];
    } else if (name && !/^\s*#/.test(line)) out[name].push(line);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('\n')]));
}

const WRITE = /\b(contents|pull-requests|actions|packages|deployments|statuses|checks|issues|security-events|pages|discussions|attestations):\s*write\b|write-all/;
const CODE = /\b(node|npm|npx|pnpm|yarn|bun|deno|python3?|perl|ruby|make|bash|zsh|sh)\b|setup-node|github-script|docker:\/\/|uses: \.\/|(^|[\s;&|(])\.\/[\w./-]+\.(sh|mjs|cjs|js|ts|py)\b|^\s*(source|\.)\s+\S/m;
// A job with no permissions of its own takes the workflow's; with none there either it gets the repo default, which may write.
function writes(text, body) {
  if (/^ {4}permissions:/m.test(body)) return WRITE.test(body);
  const top = topBlock(text, 'permissions');
  return top ? WRITE.test(top) : true;
}

test('the workflows are read', () => {
  assert.ok(workflows.includes('housekeeping.yml') && workflows.includes('sync-from-barkpark.yml'), workflows.join(', '));
});

for (const file of workflows) {
  test(`${file}: no job that can write runs repo code`, () => {
    const text = read(file);
    const all = jobs(text);
    assert.ok(Object.keys(all).length, `${file} has jobs`);
    for (const [name, body] of Object.entries(all)) {
      if (!writes(text, body)) continue;
      const hit = body.match(CODE);
      assert.equal(hit, null, `${file} job ${name} can write and runs ${hit?.[0]}`);
      assert.ok(!/secrets\./.test(body), `${file} job ${name} can write and reads a secret`);
    }
  });
}

// id-token: write is not repo write, but it is npm publish authority: such a job checks out no code and installs
// or runs nothing from the repo.
for (const file of workflows) {
  test(`${file}: a job holding id-token: write checks out no code and runs nothing from the repo`, () => {
    for (const [name, body] of Object.entries(jobs(read(file)))) {
      if (!/id-token:\s*write/.test(body)) continue;
      const hit = body.match(/actions\/checkout|npm (ci|run|test|exec)\b|\bnode (?!-p ')|npx|uses: \.\//);
      assert.equal(hit, null, `${file} job ${name} holds id-token: write and runs ${hit?.[0]}`);
    }
  });
}

test('sync-from-barkpark.yml grants nothing by default, stores no token, and pins every action', () => {
  const text = read('sync-from-barkpark.yml');
  assert.match(text, /^permissions: \{\}$/m);
  const checkouts = text.match(/uses: actions\/checkout@/g).length;
  assert.equal(text.match(/persist-credentials: false/g)?.length, checkouts, 'every checkout sets persist-credentials: false');
  for (const [, u] of text.matchAll(/uses: (\S+)/g)) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
  const all = jobs(text);
  assert.deepEqual(Object.keys(all), ['sync', 'merge']);
  const { sync, merge } = all;
  assert.match(sync, /^ {6}contents: read$/m);
  assert.match(merge, /^ {4}needs: sync$/m);
  assert.match(merge, /^ {4}permissions:\n {6}contents: write\n {6}pull-requests: write\n {6}actions: write\n {4}steps:$/m);
  assert.ok(!/continue-on-error/.test(text));
});

// The sync's token starts no workflow with its push or PR, so the sync starts check.yml itself with
// workflow_dispatch (the one event it may start a run with), waits for that run at the head it pushed, and
// merges only when it succeeded. scripts/sync-check-gate.test.mjs dry-runs that part against a fake gh.
test('sync-from-barkpark.yml runs check.yml on sync/barkpark and merges only after it passes', () => {
  const text = read('sync-from-barkpark.yml');
  const { merge } = jobs(text);
  assert.match(read('check.yml'), /^on:\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:\n {2}workflow_dispatch:\n\S/m);
  const at = (s) => {
    const i = merge.indexOf(s);
    assert.ok(i >= 0, s);
    return i;
  };
  const dispatch = at('gh workflow run check.yml --repo "$GITHUB_REPOSITORY" --ref "$BRANCH"');
  const green = at('[ "$conclusion" != success ]');
  const mergeAt = at('gh pr merge "$n" --repo "$GITHUB_REPOSITORY" --squash --delete-branch --match-head-commit "$head"');
  assert.ok(at('git push -q --force origin "HEAD:refs/heads/$BRANCH"') < dispatch && dispatch < green && green < mergeAt);
  assert.equal(merge.match(/gh pr merge/g).length, 1, 'one merge, after the check');
  assert.match(merge, /actions\/workflows\/check\.yml\/runs\?event=workflow_dispatch&head_sha=\$head&/);
  assert.doesNotMatch(merge, /--admin|--auto/);
  assert.doesNotMatch(text, /npm run check/, 'the check is check.yml\'s, not a copy in this workflow');
});
