// SPDX-License-Identifier: Apache-2.0
// doctor checks a repo's setup in one run: each check ok, or the problem with the command that fixes it;
// exit 1 while any check fails. Every repo here is a synthetic temp folder.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { htmlMissing } from './shared.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-doctor-')));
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
  const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof value === 'string' ? value : JSON.stringify(value));
  };
  return { dir, cli, put };
}

const doc = { title: 'Harbour', blocks: [{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'paragraph', text: 'The tide turns at noon.' }] };
// The React build is there in CI, where render runs; without it only the react check fails.
const reactOk = htmlMissing() === null;

test('no config and no hook: doctor prints both problems with the command that fixes each, and exits 1', () => {
  const { cli, put } = repo();
  put('docs/a.json', doc);
  const r = cli('doctor');
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.split('\n');
  assert.ok(lines.includes('config: no portable-doc.json from the folder up to the git root; fix: portable-doc init --no-hook --no-editor'), r.stdout);
  assert.ok(lines.includes('hook: not installed: .git/hooks/pre-commit; fix: portable-doc hook install'), r.stdout);
  assert.ok(lines.includes('docs: ok (1 doc in docs, all valid)'), r.stdout);
});

test('after hook install and a valid portable-doc.json every check passes, and --json lists every check', () => {
  const { cli, put } = repo();
  put('docs/a.json', doc);
  put('portable-doc.json', { lint: {}, exclude: [] });
  assert.equal(cli('hook', 'install').status, 0);
  const r = cli('doctor');
  assert.equal(r.status, reactOk ? 0 : 1, r.stdout);
  for (const name of ['node', 'config', 'hook', 'editor', 'docs']) assert.match(r.stdout, new RegExp(`^${name}: ok \\(`, 'm'));
  const j = cli('doctor', '--json');
  assert.equal(j.status, r.status);
  const { checks } = JSON.parse(j.stdout);
  assert.deepEqual(checks.map((c) => c.name), ['node', 'config', 'hook', 'editor', 'react', 'docs']);
  for (const c of checks) {
    assert.deepEqual(Object.keys(c), ['name', 'ok', 'detail', 'fix']);
    assert.equal(c.ok, c.name === 'react' ? reactOk : true, `${c.name}: ${c.detail}`);
    if (c.ok) assert.equal(c.fix, null);
    else assert.equal(typeof c.fix, 'string');
  }
});

test("a portable-doc.json with an unknown key is reported with the config reader's message", () => {
  const { cli, put } = repo();
  put('docs/a.json', doc);
  put('portable-doc.json', { lnt: {} });
  const r = cli('doctor');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^config: portable-doc\.json: unknown key "lnt"; the keys: lint, exclude, format, budget; fix: /m);
});

test('a .vscode folder without the schema mapping, and docs that fail validate, are problems with their fixes', () => {
  const { dir, cli, put } = repo();
  put('docs/a.json', doc);
  put('docs/b.json', { blocks: [{ type: 'nope' }] });
  put('docs/c.json', '{ "blocks": [');
  put('.vscode/settings.json', { 'editor.tabSize': 2 });
  const r = cli('doctor', '--json');
  const by = Object.fromEntries(JSON.parse(r.stdout).checks.map((c) => [c.name, c]));
  assert.equal(by.editor.ok, false);
  assert.equal(by.editor.fix, 'portable-doc init --no-hook --docs docs');
  assert.deepEqual([by.docs.ok, by.docs.detail, by.docs.fix], [false, '3 docs in docs, 2 fail validate', 'portable-doc explain docs, then fix each error it names']);
  put('.vscode/settings.json', { 'json.schemas': [{ fileMatch: ['**/*.pdoc.json'], url: './portable-doc.schema.json' }] });
  const again = spawnSync(process.execPath, [bin, 'doctor', path.basename(dir), '--json'], { cwd: tmp, env, encoding: 'utf8' });
  const checks = JSON.parse(again.stdout).checks;
  assert.equal(checks.find((c) => c.name === 'editor').ok, true);
  assert.equal(checks.find((c) => c.name === 'hook').fix, `cd ${path.basename(dir)} && portable-doc hook install`);
});
