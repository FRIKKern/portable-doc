// SPDX-License-Identifier: Apache-2.0
// doctor checks a repo's setup in one run: each check prints ok, or the problem and the command that
// fixes it, and it exits 1 while any check fails.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-doctor-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the CLI spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
const valid = `${JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.' }] })}\n`;
let n = 0;

/** A fresh git repo holding a docs folder with one valid doc, and no config or hook. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  execFileSync('git', ['-C', dir, 'init', '-q'], { env });
  fs.writeFileSync(path.join(dir, 'docs', 'index.json'), valid);
  const cli = (args, cwd = dir) => spawnSync(process.execPath, [bin, ...args], { cwd, env, encoding: 'utf8' });
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  return { dir, cli, put };
}

test('with no config and no hook it prints both problems with their fix commands and exits 1', () => {
  const { cli } = repo();
  const r = cli(['doctor']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^problem {2}config: no portable-doc\.json here or above it; fix: npx portable-doc init --no-hook --no-editor$/m);
  assert.match(r.stdout, /^problem {2}hook: not installed: \.git\/hooks\/pre-commit; fix: npx portable-doc hook install$/m);
  assert.match(r.stdout, /^ok {7}docs: docs: 1 doc, 0 fail validate$/m);
  assert.equal(r.stdout.trim().split('\n').length, 6, r.stdout);
});

test('after hook install and a valid portable-doc.json it exits 0', () => {
  const { cli, put } = repo();
  assert.equal(cli(['hook', 'install']).status, 0);
  put('portable-doc.json', '{ "lint": {}, "exclude": [] }\n');
  const r = cli(['doctor']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.trim().split('\n').every((line) => line.startsWith('ok ')), r.stdout);
});

test('--json lists every check, a fix only where it failed, run from outside the folder', () => {
  const { dir, cli } = repo();
  const r = cli(['doctor', dir, '--json'], tmp);
  assert.equal(r.status, 1, r.stderr);
  const { checks } = JSON.parse(r.stdout);
  assert.deepEqual(checks.map((c) => c.name), ['node', 'config', 'hook', 'editor', 'react', 'docs']);
  for (const c of checks) {
    assert.deepEqual(Object.keys(c), ['name', 'ok', 'detail', 'fix']);
    assert.equal(c.fix === null, c.ok, `${c.name}: ${c.fix}`);
  }
  assert.equal(checks.find((c) => c.name === 'hook').fix, `cd ${path.basename(dir)} && npx portable-doc hook install`);
});

test('a portable-doc.json with an unknown key is reported with the config reader\'s message', () => {
  const { cli, put } = repo();
  put('portable-doc.json', '{ "colour": "blue" }\n');
  const r = cli(['doctor']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^problem {2}config: portable-doc\.json: unknown key "colour"; the keys: lint, exclude, format, budget; fix: /m);
});

test('a .vscode folder needs a json.schemas entry mapping the docs to the schema', () => {
  const { cli, put } = repo();
  put('.vscode/settings.json', '{}\n');
  assert.match(cli(['doctor']).stdout, /^problem {2}editor: .*; fix: npx portable-doc init --no-hook$/m);
  put('.vscode/settings.json', JSON.stringify({ 'json.schemas': [{ fileMatch: ['**/*.pdoc.json'], url: './portable-doc.schema.json' }] }));
  assert.match(cli(['doctor']).stdout, /^ok {7}editor: /m);
});

test('a missing folder, two folders or "-" is a usage error', () => {
  const { cli } = repo();
  for (const args of [['no-such-folder'], ['docs', 'docs'], ['-']]) assert.equal(cli(['doctor', ...args]).status, 2, args.join(' '));
});
