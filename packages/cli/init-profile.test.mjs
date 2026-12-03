// SPDX-License-Identifier: Apache-2.0
// init --profile: strict writes a config the reader takes with its errors, budget and new-only hook; a key the
// file has is kept without --force; a team's profile file is checked by the config reader; relaxed is the defaults.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readConfig } from './config.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-init-profile-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
let n = 0;

function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  execFileSync('git', ['-C', dir, 'init', '-q'], { env });
  const init = (...args) => spawnSync(process.execPath, [bin, 'init', '--no-editor', ...args], { cwd: dir, env, encoding: 'utf8' });
  const config = () => JSON.parse(fs.readFileSync(path.join(dir, 'portable-doc.json'), 'utf8'));
  return { dir, init, config };
}

test('init --profile strict in an empty repo writes a config the reader takes, heading-jump an error and the section budget set', () => {
  const { dir, init } = repo();
  const r = init('--profile', 'strict');
  assert.equal(r.status, 0, r.stderr);
  const config = readConfig(dir);
  assert.equal(config.lint.severity['heading-jump'], 'error');
  for (const rule of ['image-alt', 'link-words', 'table-head']) assert.equal(config.lint.severity[rule], 'error', rule);
  for (const rule of ['long-sentence', 'heading-case']) assert.equal(config.lint.severity[rule], 'warning', rule);
  assert.equal(config.budget.sectionWords, 800);
  assert.match(fs.readFileSync(path.join(dir, '.git/hooks/pre-commit'), 'utf8'), /npx portable-doc check --staged --new-since HEAD/);
  // It says what each key does: a rule from its own words, any other key from the schema.
  assert.match(r.stdout, /^profile strict sets:$/m);
  assert.match(r.stdout, /^ {2}lint\.severity\.heading-jump "error": A heading level skips one/m);
  assert.match(r.stdout, /^ {2}budget\.sectionWords 800: The most words one top-level section may take\.$/m);
  assert.match(r.stdout, /^ {2}hook "check --staged --new-since HEAD": /m);
});

test('a key the file has is kept without --force and named; --force takes the profile\'s; a second run skips', () => {
  const { dir, init, config } = repo();
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { severity: { 'heading-jump': 'off', spelling: 'error' } }, exclude: ['drafts/**'] }));
  const r = init('--profile', 'strict', '--json');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const step = out.steps.find((s) => s.step === 'config');
  assert.equal(step.done, 'wrote');
  assert.match(step.why, /kept its own lint\.severity\.heading-jump, exclude; --force/);
  assert.equal(out.profile.name, 'strict');
  assert.ok(out.profile.keys.some((k) => k.key === 'budget.sectionWords' && k.value === 800 && k.does));
  const kept = config();
  assert.deepEqual([kept.lint.severity['heading-jump'], kept.lint.severity.spelling, kept.lint.severity['image-alt']], ['off', 'error', 'error']);
  assert.deepEqual(kept.exclude, ['drafts/**']);
  assert.equal(kept.budget.sectionWords, 800);
  assert.equal(JSON.parse(init('--profile', 'strict', '--json').stdout).steps.find((s) => s.step === 'config').done, 'skipped');

  assert.equal(init('--profile', 'strict', '--force').status, 0);
  assert.equal(config().lint.severity['heading-jump'], 'error');
  assert.equal(config().lint.severity.spelling, 'error', 'a key the profile does not set stays');
  assert.deepEqual(config().exclude, []);
});

test('--profile team.json with an unknown key is refused naming it; a good one is copied; --force alone is a usage error', () => {
  const { dir, init, config } = repo();
  fs.writeFileSync(path.join(dir, 'team.json'), JSON.stringify({ lint: { severity: { 'bare-url': 'error' } }, budgte: {} }));
  const r = init('--profile', 'team.json');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /team\.json: unknown key "budgte"/);
  assert.ok(!fs.existsSync(path.join(dir, 'portable-doc.json')), 'nothing written');

  fs.writeFileSync(path.join(dir, 'team.json'), JSON.stringify({ lint: { severity: { 'bare-url': 'error' } }, budget: { docWords: 3000 } }));
  const ok = init('--profile', 'team.json');
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(config(), { lint: { severity: { 'bare-url': 'error' } }, budget: { docWords: 3000 } });
  assert.match(ok.stdout, /^ {2}lint\.severity\.bare-url "error": /m);

  assert.equal(init('--profile', 'nope').status, 2);
  assert.equal(init('--force').status, 2);
});

test('relaxed matches today\'s defaults: the same file plain init writes, and the hook in its usual form', () => {
  const plain = repo();
  assert.equal(plain.init().status, 0);
  const relaxed = repo();
  const r = relaxed.init('--profile', 'relaxed');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(relaxed.config(), { lint: {}, exclude: [], format: { canonical: false } });
  assert.equal(fs.readFileSync(path.join(relaxed.dir, 'portable-doc.json'), 'utf8'), fs.readFileSync(path.join(plain.dir, 'portable-doc.json'), 'utf8'));
  assert.equal(fs.readFileSync(path.join(relaxed.dir, '.git/hooks/pre-commit'), 'utf8'), fs.readFileSync(path.join(plain.dir, '.git/hooks/pre-commit'), 'utf8'));
  assert.doesNotMatch(fs.readFileSync(path.join(relaxed.dir, '.git/hooks/pre-commit'), 'utf8'), /--new-since/);
});
