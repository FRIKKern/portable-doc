// SPDX-License-Identifier: Apache-2.0
// doctor checks a repo's setup in one run: each check prints ok, or the problem and the command that
// fixes it, and doctor exits 1 while any check fails.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseConfig } from './config.js';
import { reactMissing } from './commands/doctor.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-doctor-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
// The React build is the one check this test cannot set up: CI builds it, a bare checkout may not have.
const reactBuilt = reactMissing() === null;
const NAMES = ['node', 'config', 'hook', 'editor', 'react', 'docs'];
const DOC = { title: 'Harbour', blocks: [{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'paragraph', text: 'The tide table.' }] };
let n = 0;

/** A fresh git repo holding docs/harbour.json, a valid doc. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  execFileSync('git', ['-C', dir, 'init', '-q'], { env });
  fs.writeFileSync(path.join(dir, 'docs', 'harbour.json'), `${JSON.stringify(DOC, null, 2)}\n`);
  const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
  const put = (rel, value) => fs.writeFileSync(path.join(dir, rel), typeof value === 'string' ? value : JSON.stringify(value));
  const checks = () => {
    const r = cli('doctor', '--json');
    assert.notEqual(r.status, 2, r.stderr);
    return Object.fromEntries(JSON.parse(r.stdout).checks.map((c) => [c.name, c]));
  };
  return { dir, cli, put, checks };
}

test('with no config and no hook, doctor prints both problems with the commands that fix them and exits 1', () => {
  const { cli } = repo();
  const r = cli('doctor');
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepEqual(lines.map((l) => l.slice(0, l.indexOf(':'))), NAMES);
  assert.ok(lines.includes('config: no portable-doc.json in the folder or above it; fix: npx portable-doc init'), r.stdout);
  assert.ok(lines.includes('hook: not installed: .git/hooks/pre-commit; fix: npx portable-doc hook install'), r.stdout);
  assert.ok(lines.includes('docs: ok, 1 doc in docs, none fails validate'), r.stdout);
  assert.match(lines[0], /^node: ok, v\d+\.\d+\.\d+, portable-doc needs >=\d+$/);
});

test('after hook install and a valid portable-doc.json, every check passes and doctor exits 0', () => {
  const { cli, put, checks } = repo();
  assert.equal(cli('hook', 'install').status, 0);
  put('portable-doc.json', { lint: {}, exclude: [] });
  const r = cli('doctor');
  const failing = Object.values(checks()).filter((c) => !c.ok).map((c) => c.name);
  assert.deepEqual(failing, reactBuilt ? [] : ['react'], r.stdout);
  assert.equal(r.status, reactBuilt ? 0 : 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^hook: ok, installed: \.git\/hooks\/pre-commit$/m);
  assert.match(r.stdout, /^config: ok, portable-doc\.json$/m);
});

test('--json lists every check with name, ok, detail and fix; fix is null exactly when ok', () => {
  const { cli } = repo();
  const r = cli('doctor', '--json');
  assert.equal(r.status, 1, r.stderr);
  const { checks } = JSON.parse(r.stdout);
  assert.deepEqual(checks.map((c) => c.name), NAMES);
  for (const c of checks) {
    assert.deepEqual(Object.keys(c), ['name', 'ok', 'detail', 'fix']);
    assert.equal(typeof c.detail, 'string');
    assert.equal(c.fix === null, c.ok, `${c.name}: ${c.detail}`);
  }
});

test("a portable-doc.json with an unknown key is reported with the config reader's message", () => {
  const { put, checks } = repo();
  put('portable-doc.json', { lint: {}, colour: 'blue' });
  const { config } = checks();
  assert.equal(config.ok, false);
  assert.throws(() => parseConfig({ lint: {}, colour: 'blue' }, 'portable-doc.json'), (error) => error.message === config.detail);
  assert.match(config.detail, /unknown key "colour"/);
});

test('a .vscode folder without the schema mapping and a doc that fails validate are each reported with their fix', () => {
  const { dir, put, checks } = repo();
  fs.mkdirSync(path.join(dir, '.vscode'));
  put('.vscode/settings.json', { 'editor.tabSize': 2 });
  put('docs/broken.json', { blocks: [{ text: 'no type' }] });
  let got = checks();
  assert.deepEqual([got.editor.ok, got.editor.fix], [false, 'npx portable-doc init']);
  assert.deepEqual([got.docs.ok, got.docs.detail, got.docs.fix], [false, '2 docs in docs, 1 fails validate', 'npx portable-doc validate docs']);
  put('.vscode/settings.json', { 'json.schemas': [{ fileMatch: ['**/*.pdoc.json'], url: './portable-doc.schema.json' }] });
  got = checks();
  assert.deepEqual([got.editor.ok, got.editor.detail], [true, '.vscode/settings.json maps **/*.pdoc.json to ./portable-doc.schema.json']);
});

test('a folder argument checks that folder, and its fixes name it', () => {
  const { dir } = repo();
  const r = spawnSync(process.execPath, [bin, 'doctor', path.basename(dir), '--json'], { cwd: tmp, env, encoding: 'utf8' });
  const byName = Object.fromEntries(JSON.parse(r.stdout).checks.map((c) => [c.name, c]));
  assert.equal(byName.config.fix, `npx portable-doc init ${path.basename(dir)}`);
  assert.equal(byName.hook.fix, `cd ${path.basename(dir)} && npx portable-doc hook install`);
  assert.equal(byName.docs.detail, `1 doc in ${path.basename(dir)}/docs, none fails validate`);
});

test('stdin, two folders or a --docs outside the folder are usage errors', () => {
  const { cli } = repo();
  for (const args of [['-'], ['a', 'b'], ['--docs', '../elsewhere']]) assert.equal(cli('doctor', ...args).status, 2, args.join(' '));
});
