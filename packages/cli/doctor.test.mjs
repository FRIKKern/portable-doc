// SPDX-License-Identifier: Apache-2.0
// doctor checks a repo's setup in one run: each problem comes with the command that fixes it, and it
// exits 1 until every check passes.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseConfig } from './config.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-doctor-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
const valid = JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.' }] });
let n = 0;

/** A fresh git repo with one valid doc in docs/, no portable-doc.json and no hook. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  execFileSync('git', ['-C', dir, 'init', '-q'], { env });
  fs.writeFileSync(path.join(dir, 'docs', 'a.json'), valid);
  return dir;
}
const cli = (dir, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
const checks = (dir, ...args) => {
  const r = cli(dir, 'doctor', '--json', ...args);
  return { status: r.status, checks: Object.fromEntries(JSON.parse(r.stdout).checks.map((c) => [c.name, c])) };
};

test('with no config and no hook, doctor prints both problems with their fixes and exits 1', () => {
  const dir = repo();
  const r = cli(dir, 'doctor');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^fail {2}config: no portable-doc\.json from the folder up to the git root; fix: npx portable-doc init --no-hook --no-editor$/m);
  assert.match(r.stdout, /^fail {2}hook: not installed: \.git\/hooks\/pre-commit; fix: npx portable-doc hook install$/m);
  assert.match(r.stdout, /^ok {4}docs: 1 doc in docs\/, 0 failing validate$/m);
  assert.equal(r.stdout.trim().split('\n').length, 6, r.stdout);
});

test('after hook install and a valid portable-doc.json every check but the React build passes, and it exits 0 when that is built', () => {
  const dir = repo();
  assert.equal(cli(dir, 'hook', 'install').status, 0);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: {}, exclude: [] }));
  const r = checks(dir);
  assert.deepEqual(Object.keys(r.checks), ['node', 'config', 'hook', 'editor', 'react', 'docs']);
  for (const c of Object.values(r.checks)) {
    if (c.name !== 'react') assert.deepEqual([c.name, c.ok, c.fix], [c.name, true, null], c.detail);
    assert.equal(typeof c.detail, 'string');
  }
  // CI builds React before the tests; a bare checkout has not, and doctor names the build command.
  if (!r.checks.react.ok) assert.match(r.checks.react.fix, /^npm (run react:build|ci)$/);
  assert.equal(r.status, r.checks.react.ok ? 0 : 1);
});

test('--json lists every check, each failing one with its fix', () => {
  const { status, checks: all } = checks(repo());
  assert.equal(status, 1);
  assert.deepEqual(Object.keys(all), ['node', 'config', 'hook', 'editor', 'react', 'docs']);
  assert.deepEqual([all.config.ok, all.config.fix], [false, 'npx portable-doc init --no-hook --no-editor']);
  assert.deepEqual([all.hook.ok, all.hook.fix], [false, 'npx portable-doc hook install']);
});

test('a portable-doc.json with an unknown key is reported with the config reader\'s message', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ colour: 'blue' }));
  const { message } = (() => {
    try {
      parseConfig({ colour: 'blue' }, 'portable-doc.json');
    } catch (error) {
      return error;
    }
  })();
  assert.match(message, /unknown key "colour"/);
  const { status, checks: all } = checks(dir);
  assert.equal(status, 1);
  assert.equal(all.config.detail, message);
  assert.ok(cli(dir, 'doctor').stdout.includes(`fail  config: ${message}; fix: `));
});

test('the editor check reads .vscode/settings.json, the docs check counts failing docs, and a folder argument puts cd before each fix', () => {
  const dir = repo();
  fs.mkdirSync(path.join(dir, '.vscode'));
  fs.writeFileSync(path.join(dir, '.vscode', 'settings.json'), '{}');
  fs.writeFileSync(path.join(dir, 'docs', 'b.json'), JSON.stringify({ blocks: [{ type: 'nope' }] }));
  const { checks: all } = checks(tmp, path.basename(dir));
  const cd = `cd ${path.basename(dir)} && `;
  assert.deepEqual([all.editor.ok, all.editor.fix], [false, `${cd}npx portable-doc init --no-hook`]);
  assert.deepEqual([all.docs.ok, all.docs.detail, all.docs.fix], [false, '2 docs in docs/, 1 failing validate', `${cd}npx portable-doc validate --quiet docs`]);
  fs.writeFileSync(path.join(dir, '.vscode', 'settings.json'), JSON.stringify({ 'json.schemas': [{ fileMatch: ['**/*.pdoc.json'], url: './portable-doc.schema.json' }] }));
  assert.equal(checks(dir).checks.editor.ok, true);
});
