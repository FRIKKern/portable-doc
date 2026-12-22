// The docs-site workflow builds the site on a pull request that touches its own paths, and deploys it to GitHub Pages
// only from main: after check or the Barkpark sync finished green there and something the site is built from changed
// (the job due, docs-site-due.mjs), or when started by hand. It grants nothing at the top, gives the jobs that run
// code contents: read and nothing else (no stored credentials, no secret or token, no Pages artifact on a pull
// request), and gives the deploy job, which never runs on a pull request and only on ubuntu-latest, pages: write and
// id-token: write and nothing else. What its check before the deploy lets through is in docs-site-forward.test.mjs.
// Every action is pinned to a commit. The built site's own links and assets are
// relative, so it works under Pages' /portable-doc/ path.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { DOCS_SITE } from '../packages/cli/lsp-explain.js';
import { SITE } from './docs-site-due.mjs';
import { generateDocsSite } from './generate-docs-site.mjs';

const text = fs.readFileSync(new URL('../.github/workflows/docs-site.yml', import.meta.url), 'utf8');
const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const check = fs.readFileSync(new URL('../.github/workflows/check.yml', import.meta.url), 'utf8');

const PATHS = [
  'docs/**',
  'SPEC.md',
  'spec/**',
  'goldens/**',
  'examples/ten-lines/doc.json',
  'packages/*/README.md',
  'scripts/generate-docs-site.mjs',
  'scripts/docs-search.mjs',
  'scripts/lib/docs-*.mjs',
  'scripts/playground/**',
  '.github/workflows/docs-site.yml',
];

// Deploy only after a green run on main or when started by hand; the same condition gates the artifact upload.
const PUBLISH = "github.event_name == 'workflow_run' || github.event_name == 'workflow_dispatch'";
// The finished run must be green, this repository's own, and no pull request's (a fork's branch may be named main).
const GREEN = `github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.head_repository.full_name == github.repository && contains(fromJSON('["push","schedule","workflow_dispatch"]'), github.event.workflow_run.event)`;
const UPLOAD = 'actions/upload-pages-artifact@56afc609e74202658d3ffba0e8f6dda462b719fa # v3';
const DEPLOY = 'actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e # v4';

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

/** Each job's lines (comments dropped), by job name, in file order. */
function jobs() {
  const lines = code.slice(code.indexOf('\njobs:\n') + '\njobs:\n'.length).split('\n');
  const out = {};
  let name = null;
  for (const l of lines) {
    const m = l.match(/^ {2}([\w-]+):$/);
    if (m) out[(name = m[1])] = [];
    else if (name) out[name].push(l);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('\n')]));
}

/** The `permissions:` map of a job, as { scope: level }. */
function permissions(job) {
  const m = job.match(/^ {4}permissions:\n((?: {6}[\w-]+: \w+\n)+)/m);
  assert.ok(m, 'the job sets its own permissions');
  return Object.fromEntries([...m[1].matchAll(/^ {6}([\w-]+): (\w+)$/gm)].map((x) => [x[1], x[2]]));
}

/** The job's own keys (`if:`, `needs:` and so on), as written. */
const keys = (job) => job.split('\n').filter((l) => /^ {4}\S/.test(l)).join('\n');

test('runs on pull requests that touch the site, after check and the sync finish on main, and by hand', () => {
  assert.match(code, /^on:\n {2}workflow_run:\n {4}workflows: \[check, sync-from-barkpark\]\n {4}types: \[completed\]\n {4}branches: \[main\]\n {2}pull_request:\n/m);
  assert.deepEqual(paths('pull_request'), PATHS);
  assert.match(code, /^ {2}workflow_dispatch:\npermissions: \{\}$/m, 'workflow_dispatch takes no inputs');
  assert.deepEqual([...code.slice(code.indexOf('\non:\n'), code.indexOf('\npermissions:')).matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]), ['workflow_run', 'pull_request', 'workflow_dispatch']);
  assert.doesNotMatch(code, /pull_request_target|schedule:/);
  // workflow_run finds a workflow by its name.
  for (const [file, name] of [['check.yml', 'check'], ['sync-from-barkpark.yml', 'sync-from-barkpark']]) {
    assert.match(fs.readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8'), new RegExp(`^name: ${name}$`, 'm'));
  }
});

test('a run that will deploy nothing never takes the place of a green check that waits', () => {
  const run = 'github.event.workflow_run';
  assert.ok(code.includes(`\nconcurrency:\n  group: docs-site-\${{ github.ref }}-\${{ ${run}.name }}-\${{ ${run}.event }}-\${{ ${run}.conclusion }}\n  cancel-in-progress: \${{ github.event_name == 'pull_request' }}\n`));
});

test('the job due takes only a green run of this repository\'s own main, and hands on one commit', () => {
  const { due } = jobs();
  assert.equal(keys(due), [`    if: ${GREEN}`, '    runs-on: ubuntu-latest', '    permissions:', '    timeout-minutes: 5', '    outputs:', '    steps:'].join('\n'));
  assert.match(due, /^ {4}outputs:\n {6}commit: \$\{\{ steps\.due\.outputs\.commit \}\}\n {4}steps:$/m);
  assert.match(due, /with:\n {10}fetch-depth: 0\n {10}filter: blob:none\n {10}persist-credentials: false\n/);
  // The event's values reach the script as environment, never as part of a command.
  assert.match(due, /^ {6}- id: due\n {8}env:\n {10}RAN_WORKFLOW: \$\{\{ github\.event\.workflow_run\.name \}\}\n {10}RAN_ON: \$\{\{ github\.event\.workflow_run\.head_sha \}\}\n {8}run: node scripts\/docs-site-due\.mjs$/m);
  assert.doesNotMatch(code, /run:.*\$\{\{/);
});

test('grants nothing at the top: the jobs that run code read contents and nothing else; the deploy job writes Pages only', () => {
  assert.match(code, /^permissions: \{\}$/m);
  assert.equal(code.match(/^permissions:/gm).length, 1);
  const j = jobs();
  assert.deepEqual(Object.keys(j), ['due', 'docs-site', 'deploy']);
  assert.deepEqual(permissions(j.due), { contents: 'read' });
  assert.deepEqual(permissions(j['docs-site']), { contents: 'read' });
  assert.deepEqual(permissions(j.deploy), { pages: 'write', 'id-token': 'write' });
  assert.equal(code.match(/permissions:/g).length, 4);
  for (const name of ['due', 'docs-site']) assert.doesNotMatch(j[name], /:\s*write\b|id-token|environment:/);
  assert.doesNotMatch(code, /write-all|secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN/);
});

test('the build job runs on a pull request, builds the commit due named, uploads the Pages artifact only for a deploy, and keeps no credentials', () => {
  const build = jobs()['docs-site'];
  // A skipped due (a pull request, a dispatch) must not skip the build; a due that failed or named no commit must.
  assert.ok(keys(build).startsWith("    needs: due\n    if: ${{ !cancelled() && (github.event_name != 'workflow_run' || (needs.due.result == 'success' && needs.due.outputs.commit != '')) }}\n"));
  assert.match(build, /with:\n {10}ref: \$\{\{ needs\.due\.outputs\.commit \}\}\n {10}persist-credentials: false\n/);
  // The commit deploy is given is read before any code from the repository runs.
  assert.match(build, /^ {4}outputs:\n {6}commit: \$\{\{ steps\.built\.outputs\.commit \}\}\n {4}steps:$/m);
  assert.match(build, /persist-credentials: false\n {6}- id: built\n {8}run: echo "commit=\$\(git rev-parse HEAD\)" >> "\$GITHUB_OUTPUT"\n {6}- uses: actions\/setup-node/);
  const ifs = [...build.matchAll(/^ {8}if: (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(ifs, [PUBLISH], 'one step is conditional: the upload');
  assert.match(build, new RegExp(`^ {6}- name: [^\\n]+\\n {8}if: ${PUBLISH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n {8}uses: ${UPLOAD.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n {8}with:\\n {10}path: dist/docs-site/$`, 'm'));
  assert.doesNotMatch(PUBLISH, /pull_request/);
  assert.doesNotMatch(build, /deploy-pages/);
  // The upload is the last step: nothing the job does after it could change what Pages gets.
  assert.ok(build.trimEnd().endsWith('path: dist/docs-site/'));
});

test('the deploy job runs after the build, only when that passed and never on a pull request, on ubuntu-latest in github-pages, one at a time', () => {
  const deploy = jobs().deploy;
  assert.equal(keys(deploy), [
    `    if: \${{ !cancelled() && needs.docs-site.result == 'success' && (${PUBLISH}) }}`,
    '    needs: docs-site',
    '    runs-on: ubuntu-latest',
    '    permissions:',
    '    environment:',
    '    concurrency:',
    '    timeout-minutes: 25',
    '    steps:',
  ].join('\n'));
  assert.match(deploy, /^ {4}environment:\n {6}name: github-pages\n {6}url: \$\{\{ steps\.deployment\.outputs\.page_url \}\}$/m);
  assert.match(deploy, /^ {4}concurrency:\n {6}group: pages\n {6}cancel-in-progress: false$/m);
  assert.doesNotMatch(deploy, /self-hosted|studio-pd/);
  // Two steps: the check, and the deploy when it said go. Nothing is checked out or run from the repository, and the
  // commit reaches the check as environment, never as part of a command.
  assert.deepEqual([...deploy.matchAll(/^ {6}- (.+)$/gm)].map((m) => m[1]), ['name: Only forward on main', 'name: Deploy to GitHub Pages']);
  assert.ok(deploy.includes(`\n        id: forward\n        env:\n          COMMIT: \${{ needs.docs-site.outputs.commit }}\n          SITE: ${DOCS_SITE}\n        run: |\n`));
  assert.ok(deploy.trimEnd().endsWith(`\n        id: deployment\n        if: steps.forward.outputs.go == 'true'\n        uses: ${DEPLOY}`));
  assert.equal(deploy.match(/\$\{\{/g).length, 3, 'the job condition, the page address and the commit');
  assert.doesNotMatch(deploy, /checkout|with:|continue-on-error/);
});

test('a same-repository pull request runs where check.yml runs it; a fork and everything that deploys run on ubuntu-latest', () => {
  const runsOn = (t) => t.split('\n').filter((l) => /^\s*runs-on:/.test(l));
  // check.yml's pull-request clause, alone: what Pages serves is built on GitHub's runner, never the Studio.
  const SAME_REPO = 'github.event.pull_request.head.repo.full_name == github.repository';
  assert.ok(runsOn(check)[0].includes(`vars.USE_STUDIO_RUNNER == 'true'`) && runsOn(check)[0].includes(SAME_REPO));
  assert.deepEqual(runsOn(code), [
    '    runs-on: ubuntu-latest',
    `    runs-on: \${{ (vars.USE_STUDIO_RUNNER == 'true' && github.event_name == 'pull_request' && ${SAME_REPO}) && fromJSON('["self-hosted","studio-pd"]') || 'ubuntu-latest' }}`,
    '    runs-on: ubuntu-latest',
  ]);
});

test('pins every action to a commit, with its version noted', () => {
  const uses = [...code.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(uses.map((u) => u.split('@')[0]), ['actions/checkout', 'actions/setup-node', 'actions/checkout', 'actions/setup-node', 'actions/upload-pages-artifact', 'actions/deploy-pages']);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
  for (const l of code.split('\n').filter((x) => /uses: /.test(x))) assert.match(l, / # v\d+$/, l);
});

test('installs, builds the site and fails unless the index and the playground page exist', () => {
  const runs = [...code.matchAll(/^ {6}- run: (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(runs.slice(1), ['npm ci', 'npm run react:build', 'npm run docs:site']);
  assert.match(code, /for f in index\.html playground\.html; do\n\s+test -s "dist\/docs-site\/\$f" \|\| \{ echo "::error::[^"]*"; exit 1; \}\n\s+done/);
  assert.doesNotMatch(code, /continue-on-error|\|\| true/);
});

test('pushes, releases and publishes nothing else', () => {
  assert.doesNotMatch(code, /git push|gh |npm publish|release|upload-artifact|download-artifact/i);
});

test('Pages serves the site at the docs address the CLI links to', () => {
  assert.equal(DOCS_SITE, 'https://frikkern.github.io/portable-doc/');
  assert.ok(text.includes(DOCS_SITE));
  assert.equal(SITE, DOCS_SITE, 'docs-site-due.mjs asks the same site');
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-site-pages-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('the built index and playground work under /portable-doc/: no root-absolute reference, every local one resolves, and .nojekyll is there', () => {
  const site = path.join(tmp, 'site');
  generateDocsSite(site, { bundle: false });
  assert.ok(fs.existsSync(path.join(site, '.nojekyll')), '.nojekyll is written');
  for (const page of ['index.html', 'playground.html']) {
    const html = fs.readFileSync(path.join(site, page), 'utf8');
    const refs = [...html.matchAll(/\b(?:href|src|action|poster)="([^"]*)"|url\(\s*["']?([^)"']+)/g)].map((m) => m[1] ?? m[2]);
    assert.ok(refs.length > 10, `${page} has its references`);
    const rooted = refs.filter((r) => r.startsWith('/') && !r.startsWith('//'));
    assert.deepEqual(rooted, [], `${page}: a root-absolute reference breaks under /portable-doc/`);
    for (const ref of refs) {
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(ref) || ref === '') continue;
      const file = decodeURIComponent(ref.split(/[?#]/)[0]);
      assert.ok(fs.existsSync(path.join(site, file)), `${page}: ${ref} names no file in the site`);
    }
  }
});
