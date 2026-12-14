// The editor-ci workflow builds, typechecks and tests packages/editor on GitHub's hosted runners, and only that: it
// is path-filtered (plus workflow_dispatch), grants nothing at the top and contents: read to its one job, runs on
// ubuntu-24.04 and never the self-hosted Studio runners, pins every action to the commit docs-site.yml pins, stores
// no credentials, reads no secret or token, and uploads, pushes or publishes nothing. Its steps are the editor's
// own: npm ci on its lockfile, build, a strict tsc of its declarations, npm test held to the chain's file count,
// and pack:check; and the scripts they name exist in packages/editor.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chain } from '../packages/editor/scripts/test-chain.mjs';

const text = fs.readFileSync(new URL('../.github/workflows/editor-ci.yml', import.meta.url), 'utf8');
const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const docsSite = fs.readFileSync(new URL('../.github/workflows/docs-site.yml', import.meta.url), 'utf8');
const editorPkg = JSON.parse(fs.readFileSync(new URL('../packages/editor/package.json', import.meta.url), 'utf8'));

const PATHS = [
  'packages/editor/**',
  'spec/**',
  'goldens/**',
  'conformance/**',
  'SOURCE.json',
  'package.json',
  'package-lock.json',
  '.github/workflows/editor-ci.yml',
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

/** Each step's command: the text after `run: `, or the lines of a `run: |` block joined with newlines. */
function runs() {
  const lines = code.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^ {6}(?:- |  )run: (.*)$/);
    if (!m) continue;
    if (m[1] !== '|') {
      out.push(m[1]);
      continue;
    }
    const body = [];
    while (i + 1 < lines.length && /^ {10}/.test(lines[i + 1])) body.push(lines[++i].slice(10));
    out.push(body.join('\n'));
  }
  return out;
}

test('runs on pull requests and pushes to main that touch the editor or what its tests read, and on demand', () => {
  assert.match(code, /^on:\n {2}push:\n {4}branches: \[main\]\n {4}paths:\n/m);
  assert.deepEqual(paths('push'), PATHS);
  assert.deepEqual(paths('pull_request'), PATHS);
  assert.match(code, /^ {2}workflow_dispatch:$/m);
  assert.doesNotMatch(code, /pull_request_target|workflow_run|schedule:|merge_group/);
});

test('grants nothing at the top and contents: read to its one job, and reads no secret or token', () => {
  assert.match(code, /^permissions: \{\}$/m);
  const jobs = code.slice(code.indexOf('\njobs:\n'));
  assert.deepEqual([...jobs.matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]), ['editor']);
  assert.match(jobs, /^ {4}permissions:\n {6}contents: read\n {4}\S/m);
  assert.equal(code.match(/permissions:/g).length, 2);
  assert.doesNotMatch(code, /:\s*write\b|write-all|secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN|id-token|token:/);
});

test('runs on a GitHub-hosted runner only, never the self-hosted Studio runners', () => {
  const runsOn = code.split('\n').filter((l) => /^\s*runs-on:/.test(l));
  assert.deepEqual(runsOn, ['    runs-on: ubuntu-24.04']);
  assert.doesNotMatch(code, /self-hosted|studio|USE_STUDIO_RUNNER|vars\./i);
});

test('pins every action to the commit docs-site.yml pins, with no stored credentials', () => {
  const uses = [...code.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(uses.map((u) => u.split('@')[0]), ['actions/checkout', 'actions/checkout', 'actions/setup-node']);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
  const pinned = new Set([...docsSite.matchAll(/uses: (\S+)/g)].map((m) => m[1]));
  for (const u of uses) assert.ok(pinned.has(u), `${u} is pinned as in docs-site.yml`);
  assert.equal(code.match(/actions\/checkout@/g).length, code.match(/^ {10}persist-credentials: false$/gm).length);
});

test('reads only Barkpark fixtures the sync does not copy, at the commit SOURCE.json records', () => {
  assert.match(
    code,
    /run: \|\n {10}commit=\$\(jq -r \.commit SOURCE\.json\)\n {10}\[\[ "\$commit" =~ \^\[0-9a-f\]\{40\}\$ \]\] \|\| \{ echo "::error::[^"]*"; exit 1; \}\n/,
  );
  assert.match(
    code,
    / {8}with:\n {10}repository: FRIKKern\/barkpark\n {10}ref: \$\{\{ steps\.source\.outputs\.commit \}\}\n {10}path: \.barkpark\n {10}sparse-checkout: \|\n {12}api\/test\/support\/fixtures\n {12}\.demo-content\n {10}persist-credentials: false\n/,
  );
  const stage = runs().find((r) => r.includes('git archive'));
  assert.ok(stage, 'a step stages the editor');
  assert.match(stage, /^git archive --format=tar HEAD:packages\/editor \| tar -x -C "\$EDITOR"$/m);
  assert.match(stage, /^git archive --format=tar HEAD spec goldens conformance \| tar -x -C "\$BP\/api\/priv\/portable_doc"$/m);
  assert.match(stage, /^BP="\$RUNNER_TEMP\/barkpark"$/m);
});

test("installs, builds, typechecks, tests and pack-checks the editor with its own scripts", () => {
  const all = runs();
  const one = all.filter((r) => !r.includes('\n'));
  assert.deepEqual(one, [
    'npm ci',
    'cd "$EDITOR" && npm ci',
    'cd "$EDITOR" && npm run build',
    'cd "$EDITOR" && "$GITHUB_WORKSPACE/node_modules/.bin/tsc" --noEmit --strict --target es2022 --lib es2022,dom --module esnext --moduleResolution bundler index.d.ts contract.d.ts',
    'cd "$EDITOR" && npm run pack:check',
  ]);
  const t = all.find((r) => r.includes('npm test'));
  assert.ok(t, 'a step runs npm test');
  assert.match(t, /^set -euo pipefail$/m);
  assert.match(t, /^files=\$\(node scripts\/test-chain\.mjs --list \| grep -c \.\)$/m);
  assert.match(t, /^\[ "\$files" -gt 0 \] \|\| \{ echo "::error::[^"]*"; exit 1; \}$/m);
  assert.match(t, /^npm test 2>&1 \| tee "\$RUNNER_TEMP\/editor-test\.log"$/m);
  assert.match(t, /^grep -qx "npm test: \$files files passed" "\$RUNNER_TEMP\/editor-test\.log" \|\| \{ echo "::error::[^"]*"; exit 1; \}$/m);
  // The steps call what packages/editor has: a rename there fails here, not in a run.
  for (const s of ['build', 'test', 'pack:check']) assert.equal(typeof editorPkg.scripts[s], 'string', `packages/editor has npm run ${s}`);
  assert.equal(editorPkg.scripts.test, 'node scripts/test-chain.mjs');
  for (const f of ['package-lock.json', 'index.d.ts', 'contract.d.ts']) {
    assert.ok(fs.existsSync(new URL(`../packages/editor/${f}`, import.meta.url)), `packages/editor/${f} exists`);
  }
  assert.ok(chain().length > 0, "the editor's test chain lists files");
  assert.doesNotMatch(code, /hosts|chrome|puppeteer|playwright/i);
});

test('fails if the run changed the checkout, and never skips a failure', () => {
  const last = runs().at(-1);
  assert.match(last, /^git diff --exit-code$/m);
  assert.match(last, /^left=\$\(git status --porcelain --untracked-files=all\)$/m);
  assert.match(last, /^\[ -z "\$left" \] \|\| \{ echo "\$left"; echo "::error::[^"]*"; exit 1; \}$/m);
  assert.doesNotMatch(code, /continue-on-error|\|\| true|if:/);
});

test('uploads, pushes and publishes nothing', () => {
  assert.doesNotMatch(code, /deploy|upload|pages|artifact|git push|gh |npm publish|release/i);
});
