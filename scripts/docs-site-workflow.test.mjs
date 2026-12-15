// The docs-site workflow builds the site on a change to what it is built from, and deploys it to GitHub Pages only
// from main: it is path-filtered, grants nothing at the top, gives its build job contents: read and nothing else
// (no stored credentials, no secret or token, no Pages artifact on a pull request), and gives the deploy job, which
// runs only on a push to main or a dispatch and only on ubuntu-latest, pages: write and id-token: write and nothing
// else. Every action is pinned to a commit. The built site's own links and assets are relative, so it works under
// Pages' /portable-doc/ path.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { DOCS_SITE } from '../packages/cli/lsp-explain.js';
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

// Deploy only from a push to main or a run started by hand; the same condition gates the artifact upload.
const PUBLISH = "(github.event_name == 'push' && github.ref == 'refs/heads/main') || github.event_name == 'workflow_dispatch'";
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

test('runs on pull requests and pushes to main, filtered to what the site is built from, and by hand', () => {
  assert.match(code, /^on:\n {2}push:\n {4}branches: \[main\]\n {4}paths:\n/m);
  assert.deepEqual(paths('push'), PATHS);
  assert.deepEqual(paths('pull_request'), PATHS);
  assert.match(code, /^ {2}workflow_dispatch:\npermissions: \{\}$/m, 'workflow_dispatch takes no inputs');
  assert.deepEqual([...code.slice(code.indexOf('\non:\n'), code.indexOf('\npermissions:')).matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]), ['push', 'pull_request', 'workflow_dispatch']);
  assert.doesNotMatch(code, /pull_request_target|workflow_run|schedule:/);
});

test('grants nothing at the top: the build job reads contents and nothing else; the deploy job writes Pages only', () => {
  assert.match(code, /^permissions: \{\}$/m);
  assert.equal(code.match(/^permissions:/gm).length, 1);
  const j = jobs();
  assert.deepEqual(Object.keys(j), ['docs-site', 'deploy']);
  assert.deepEqual(permissions(j['docs-site']), { contents: 'read' });
  assert.deepEqual(permissions(j.deploy), { pages: 'write', 'id-token': 'write' });
  assert.equal(code.match(/permissions:/g).length, 3);
  assert.doesNotMatch(j['docs-site'], /:\s*write\b|id-token|environment:/);
  assert.doesNotMatch(code, /write-all|secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN/);
});

test('the build job runs on a pull request, uploads the Pages artifact only on a push to main or a dispatch, and keeps no credentials', () => {
  const build = jobs()['docs-site'];
  assert.doesNotMatch(build, /^ {4}if:/m, 'the build itself runs on every trigger, pull requests included');
  assert.match(build, /persist-credentials: false/);
  const ifs = [...build.matchAll(/^ {8}if: (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(ifs, [PUBLISH], 'one step is conditional: the upload');
  assert.match(build, new RegExp(`^ {6}- name: [^\\n]+\\n {8}if: ${PUBLISH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n {8}uses: ${UPLOAD.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n {8}with:\\n {10}path: dist/docs-site/$`, 'm'));
  assert.doesNotMatch(PUBLISH, /pull_request/);
  assert.doesNotMatch(build, /deploy-pages/);
  // The upload is the last step: nothing the job does after it could change what Pages gets.
  assert.ok(build.trimEnd().endsWith('path: dist/docs-site/'));
});

test('the deploy job runs after the build, only on a push to main or a dispatch, on ubuntu-latest in github-pages, one at a time', () => {
  const deploy = jobs().deploy;
  assert.equal(deploy.split('\n').filter((l) => /^ {4}\S/.test(l)).join('\n'), [
    `    if: ${PUBLISH}`,
    '    needs: docs-site',
    '    runs-on: ubuntu-latest',
    '    permissions:',
    '    environment:',
    '    concurrency:',
    '    timeout-minutes: 10',
    '    steps:',
  ].join('\n'));
  assert.match(deploy, /^ {4}environment:\n {6}name: github-pages\n {6}url: \$\{\{ steps\.deployment\.outputs\.page_url \}\}$/m);
  assert.match(deploy, /^ {4}concurrency:\n {6}group: pages\n {6}cancel-in-progress: false$/m);
  assert.doesNotMatch(deploy, /self-hosted|studio-pd/);
  // One step, the deploy: it checks out and runs nothing from the repository.
  assert.match(deploy, new RegExp(`^ {4}steps:\\n {6}- name: [^\\n]+\\n {8}id: deployment\\n {8}uses: ${DEPLOY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
  assert.doesNotMatch(deploy, /run:|checkout|with:/);
});

test('a same-repository pull request runs where check.yml runs it; a fork, a push and a dispatch run on ubuntu-latest', () => {
  const runsOn = (t) => t.split('\n').filter((l) => /^\s*runs-on:/.test(l));
  // check.yml's pull-request clause, alone: what Pages serves is built on GitHub's runner, never the Studio.
  const SAME_REPO = 'github.event.pull_request.head.repo.full_name == github.repository';
  assert.ok(runsOn(check)[0].includes(`vars.USE_STUDIO_RUNNER == 'true'`) && runsOn(check)[0].includes(SAME_REPO));
  assert.deepEqual(runsOn(code), [
    `    runs-on: \${{ (vars.USE_STUDIO_RUNNER == 'true' && github.event_name == 'pull_request' && ${SAME_REPO}) && fromJSON('["self-hosted","studio-pd"]') || 'ubuntu-latest' }}`,
    '    runs-on: ubuntu-latest',
  ]);
});

test('pins every action to a commit, with its version noted', () => {
  const uses = [...code.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(uses.map((u) => u.split('@')[0]), ['actions/checkout', 'actions/setup-node', 'actions/upload-pages-artifact', 'actions/deploy-pages']);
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
