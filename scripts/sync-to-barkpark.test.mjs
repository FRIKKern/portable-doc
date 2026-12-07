// The dry-run sync to Barkpark prints the pull request it would open for a spec or golden change, or
// "nothing to sync", and its workflow can only read: no write permission, no token or secret, no push and no
// pull request opened.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BARKPARK_PACK } from './lib/pack.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sync to barkpark test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const hash = (text) => createHash('sha256').update(text).digest('hex');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const SPEC = '{"title":"blocks"}\n';
const GOLDEN = '{"type":"heading","tag":"a"}\n';
let n = 0;

/** A portable-doc folder and a Barkpark checkout holding the same spec/ and goldens/ (and a conformance/ the sync ignores). */
function pair() {
  const dir = path.join(tmp, `case ${n++}`);
  const from = path.join(dir, 'portable-doc');
  const bp = path.join(dir, 'barkpark');
  for (const root of [from, path.join(bp, BARKPARK_PACK)]) {
    write(path.join(root, 'spec', 'blocks.schema.json'), SPEC);
    write(path.join(root, 'goldens', 'blocks', 'heading.golden.json'), GOLDEN);
    write(path.join(root, 'goldens', 'stamp.json'), '{}\n');
  }
  write(path.join(bp, BARKPARK_PACK, 'conformance', 'ref.json'), '{}\n');
  return { from, bp };
}

const run = (args) => spawnSync(process.execPath, [path.join(scripts, 'sync-to-barkpark.mjs')].concat(args), { cwd: tmp, encoding: 'utf8' });

test('equal folders print nothing to sync', () => {
  const { from, bp } = pair();
  const r = run([bp, '--commit', COMMIT, '--from', from]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `nothing to sync: spec/ and goldens/ match FRIKKern/barkpark ${BARKPARK_PACK}\n`);
});

test('a changed golden, a new spec field and a new golden print the branch, title, file list and body', () => {
  const { from, bp } = pair();
  const spec = '{"title":"blocks","properties":{"lang":{"type":"string"}}}\n';
  const golden = '{"type":"heading","tag":"b"}\n';
  const added = '{"type":"quote"}\n';
  write(path.join(from, 'spec', 'blocks.schema.json'), spec);
  write(path.join(from, 'goldens', 'blocks', 'heading.golden.json'), golden);
  write(path.join(from, 'goldens', 'blocks', 'quote.golden.json'), added);
  fs.rmSync(path.join(from, 'goldens', 'stamp.json'));
  const before = fs.readdirSync(path.join(bp, BARKPARK_PACK, 'goldens', 'blocks'));
  const r = run([bp, '--commit', COMMIT, '--from', from]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    'Dry run: the pull request a sync would open in FRIKKern/barkpark. Nothing was pushed or opened.',
    '',
    'branch: sync/portable-doc-0123456789ab',
    'title: Sync spec and goldens from portable-doc 0123456789ab',
    '',
    'files:',
    `  M ${BARKPARK_PACK}/goldens/blocks/heading.golden.json`,
    `  A ${BARKPARK_PACK}/goldens/blocks/quote.golden.json`,
    `  D ${BARKPARK_PACK}/goldens/stamp.json`,
    `  M ${BARKPARK_PACK}/spec/blocks.schema.json`,
    '',
    'body:',
    `Copies \`spec/\` and \`goldens/\` from FRIKKern/portable-doc at ${COMMIT} into \`${BARKPARK_PACK}/\`: 4 files.`,
    '',
    '| File | Change | sha256 |',
    '|---|---|---|',
    `| \`goldens/blocks/heading.golden.json\` | changed | \`${hash(golden)}\` |`,
    `| \`goldens/blocks/quote.golden.json\` | added | \`${hash(added)}\` |`,
    '| `goldens/stamp.json` | removed | - |',
    `| \`spec/blocks.schema.json\` | changed | \`${hash(spec)}\` |`,
    '',
  ].join('\n'));
  assert.deepEqual(fs.readdirSync(path.join(bp, BARKPARK_PACK, 'goldens', 'blocks')), before, 'the Barkpark checkout is left as it was');
});

test('a missing commit, a short commit or a folder with no spec/ is a usage error', () => {
  const { from, bp } = pair();
  for (const args of [[bp, '--from', from], [bp, '--commit', 'abc123', '--from', from], [bp, '--commit', COMMIT, '--from', tmp], ['--commit', COMMIT]]) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /usage: node scripts\/sync-to-barkpark\.mjs/);
  }
});

const text = fs.readFileSync(new URL('../.github/workflows/sync-to-barkpark.yml', import.meta.url), 'utf8');
const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

test('the workflow says at the top that it is a dry run and that enabling it is owner-only with a cross-repo token', () => {
  assert.match(text, /^# DRY RUN ONLY\. Enabling a real sync to Barkpark .* is owner-only and needs a cross-repo token/s);
});

test('the workflow runs on push to main touching spec or goldens and by hand, and only on main', () => {
  assert.match(code, /^on:\n {2}push:\n {4}branches: \[main\]\n {4}paths:\n {6}- 'spec\/\*\*'\n {6}- 'goldens\/\*\*'\n {2}workflow_dispatch:\n\S/m);
  assert.match(code, /^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
  assert.doesNotMatch(code, /pull_request|workflow_run|schedule:/);
});

test('the workflow holds no write permission, no token or secret, and stores no credentials', () => {
  assert.match(code, /^permissions: \{\}$/m);
  assert.match(code, /^ {4}permissions:\n {6}contents: read\n {4}\S/m);
  assert.equal(code.match(/permissions:/g).length, 2);
  assert.doesNotMatch(code, /:\s*write\b|write-all|secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN|token:|id-token/);
  const uses = [...code.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(uses.map((u) => u.split('@')[0]), ['actions/checkout', 'actions/checkout', 'actions/setup-node']);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
  assert.equal(code.match(/persist-credentials: false/g)?.length, 2);
});

test('the workflow pushes, opens and publishes nothing: it only runs the dry run and writes the summary', () => {
  assert.doesNotMatch(code, /git (push|commit|remote)|\bgh |create-pull-request|npm (publish|ci|install)|upload|deploy|continue-on-error|\|\| true/);
  const run = code.slice(code.indexOf('        run: |\n') + 14).split('\n').map((l) => l.trim()).filter(Boolean);
  assert.deepEqual(run, [
    'set -euo pipefail',
    'node scripts/sync-to-barkpark.mjs .barkpark --commit "$GITHUB_SHA" > "$RUNNER_TEMP/dry-run.txt"',
    'cat "$RUNNER_TEMP/dry-run.txt"',
    `{ echo '~~~~text'; cat "$RUNNER_TEMP/dry-run.txt"; echo '~~~~'; } >> "$GITHUB_STEP_SUMMARY"`,
  ]);
  assert.equal(code.match(/^\s+(- )?run:/gm).length, 1);
});
