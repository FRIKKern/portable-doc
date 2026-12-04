// housekeeping.yml pushes to main. Builder code (packages/mcp/tools/*.js, the import format files and what
// they import) runs when the MCP tool table and the import formats table are generated, so it must never run
// in a job that holds a write token: a job with any write permission runs no node, npm or npx and sets up no
// Node; every generator runs in a contents: read job, and a failing one fails the run. The push job takes
// exactly the files the generate job uploads, and every action is pinned to a commit. It runs hourly and on demand,
// never on push: a refresh commit on every merge left every open pull request behind main again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  for (const cmd of ['scripts/readme-timeline.mjs', 'scripts/generate-roadmap.mjs', 'scripts/generate-heatmap.mjs', 'scripts/check-docs.mjs --timeline-from-job', 'packages/mcp/readme.mjs', 'packages/cli/import-formats-readme.mjs', 'packages/cli/writers-readme.mjs', 'packages/cli/readme.mjs']) {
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

test('it runs hourly at an off minute and on demand, never on push or for a pull request', () => {
  const lines = text.split('\n');
  const start = lines.indexOf('on:');
  assert.ok(start >= 0, 'housekeeping.yml has a top-level on: line');
  const end = lines.findIndex((line, i) => i > start && /^\S/.test(line));
  const on = lines.slice(start + 1, end).filter((line) => line.trim() && !/^\s*#/.test(line));
  assert.deepEqual(on, ['  schedule:', "    - cron: '23 * * * *'", '  workflow_dispatch:']);
  assert.equal(text.split('\n').filter((line) => line === 'on:').length, 1, 'one on: block');
});

test('every action is pinned to a commit', () => {
  const uses = [...text.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 4);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
});
