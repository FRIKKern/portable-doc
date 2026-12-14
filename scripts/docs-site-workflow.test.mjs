// The docs-site workflow builds the site on a change to what it is built from, and only builds it: it is
// path-filtered, grants nothing at the top and contents: read to its one job, pins every action to a commit,
// reads no secret or token, and deploys, uploads, pushes or publishes nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const text = fs.readFileSync(new URL('../.github/workflows/docs-site.yml', import.meta.url), 'utf8');
const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const check = fs.readFileSync(new URL('../.github/workflows/check.yml', import.meta.url), 'utf8');

const PATHS = [
  'docs/**',
  'SPEC.md',
  'spec/**',
  'goldens/**',
  'packages/*/README.md',
  'scripts/generate-docs-site.mjs',
  'scripts/docs-search.mjs',
  'scripts/lib/docs-*.mjs',
  'scripts/playground/**',
  '.github/workflows/docs-site.yml',
];

/** The `paths:` list under the given trigger. */
function paths(trigger) {
  const block = code.slice(code.indexOf(`\n  ${trigger}:\n`) + 1).split('\n').slice(1);
  const i = block.findIndex((l) => l === '    paths:');
  assert.ok(i >= 0, `${trigger} has a paths filter`);
  const out = [];
  for (const l of block.slice(i + 1)) {
    const m = l.match(/^ {6}- '([^']+)'$/);
    if (!m) break;
    out.push(m[1]);
  }
  return out;
}

test('runs on pull requests and pushes to main, filtered to what the site is built from', () => {
  assert.match(code, /^on:\n {2}push:\n {4}branches: \[main\]\n {4}paths:\n/m);
  assert.deepEqual(paths('push'), PATHS);
  assert.deepEqual(paths('pull_request'), PATHS);
  assert.doesNotMatch(code, /pull_request_target|workflow_run|schedule:|workflow_dispatch/);
});

test('grants nothing at the top and contents: read to its one job, and reads no secret or token', () => {
  assert.match(code, /^permissions: \{\}$/m);
  const jobs = code.slice(code.indexOf('\njobs:\n'));
  assert.deepEqual([...jobs.matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]), ['docs-site']);
  assert.match(jobs, /^ {4}permissions:\n {6}contents: read\n {4}\S/m);
  assert.equal(code.match(/permissions:/g).length, 2);
  assert.doesNotMatch(code, /:\s*write\b|write-all|secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN|id-token/);
});

test('runs where check.yml runs, and pins every action to a commit with no stored credentials', () => {
  const runsOn = (t) => t.split('\n').filter((l) => /^\s*runs-on:/.test(l));
  // check.yml's expression, less the clause for the Barkpark sync's dispatch (decision 0018): this workflow has no
  // workflow_dispatch trigger, and the test above keeps the word out of it.
  const SYNC_DISPATCH = " || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/sync/barkpark')";
  assert.ok(runsOn(check)[0].includes(SYNC_DISPATCH));
  assert.deepEqual(runsOn(code), [runsOn(check)[0].replace(SYNC_DISPATCH, '')]);
  const uses = [...code.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(uses.map((u) => u.split('@')[0]), ['actions/checkout', 'actions/setup-node']);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
  assert.match(code, /persist-credentials: false/);
});

test('installs, builds the site and fails unless the index and the playground page exist', () => {
  const runs = [...code.matchAll(/^ {6}- run: (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(runs.slice(1), ['npm ci', 'npm run react:build', 'npm run docs:site']);
  assert.match(code, /for f in index\.html playground\.html; do\n\s+test -s "dist\/docs-site\/\$f" \|\| \{ echo "::error::[^"]*"; exit 1; \}\n\s+done/);
  assert.doesNotMatch(code, /continue-on-error|\|\| true|if:/);
});

test('deploys, uploads, pushes and publishes nothing', () => {
  assert.doesNotMatch(code, /deploy|upload|pages|artifact|git push|gh |npm publish|release/i);
});
