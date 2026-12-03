// SPDX-License-Identifier: Apache-2.0
// doctor also checks what portable-doc.json names: the baseline, the check cache, the templates folder, the lint
// dictionaries, the search index and the lsp settings, each problem with the command or edit that fixes it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { reactMissing } from './commands/doctor.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-doctor-more-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
const DOC = { title: 'Harbour', blocks: [{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'paragraph', text: 'The tide table.' }] };
const MORE = ['baseline', 'cache', 'templates', 'dictionaries', 'index', 'lsp'];
let n = 0;

/** A fresh git repo holding docs/harbour.json, with `files` ({ path: text or JSON }) written into it. */
function repo(files = {}) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  execFileSync('git', ['-C', dir, 'init', '-q'], { env });
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof value === 'string' ? value : JSON.stringify(value));
  };
  put('docs/harbour.json', DOC);
  for (const [rel, value] of Object.entries(files)) put(rel, value);
  const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
  const doctor = () => {
    const r = cli('doctor', '--json');
    assert.notEqual(r.status, 2, r.stderr);
    const checks = JSON.parse(r.stdout).checks;
    return { status: r.status, checks, by: Object.fromEntries(checks.map((c) => [c.name, c])) };
  };
  return { dir, cli, put, doctor };
}

test('a missing baseline, an invalid template and a 60 MB dictionary are three problems, each with its fix, and exit 1', () => {
  const { dir, cli, doctor } = repo({
    'portable-doc.json': { baseline: 'check-baseline.json', templates: 'templates', lint: { dictionaries: ['words.dic'] } },
    'templates/good.json': { title: '{{title}}', blocks: [{ type: 'paragraph', text: 'Written {{date}}.' }] },
    'templates/bad.json': '{ "title": ',
    'words.dic': 'harbour\n',
  });
  fs.truncateSync(path.join(dir, 'words.dic'), 60 * 1024 * 1024);
  const { status, checks, by } = doctor();
  assert.equal(status, 1);
  assert.deepEqual(checks.filter((c) => MORE.includes(c.name)).map((c) => [c.name, c.ok]), [['baseline', false], ['templates', false], ['dictionaries', false]]);
  assert.match(by.baseline.detail, /check-baseline\.json: cannot be read as a baseline/);
  assert.equal(by.baseline.fix, 'npx portable-doc check docs --write-baseline check-baseline.json, or edit "baseline" in portable-doc.json');
  assert.match(by.templates.detail, /^2 templates in templates, 1 new cannot use: templates\/bad\.json: /);
  assert.match(by.templates.fix, /npx portable-doc validate/);
  assert.match(by.dictionaries.detail, /more than the 52428800 \(50 MB\) lint reads/);
  assert.match(by.dictionaries.fix, /^edit lint\.dictionaries in portable-doc\.json/);
  const text = cli('doctor');
  assert.equal(text.status, 1);
  assert.match(text.stdout, /^baseline: .+; fix: npx portable-doc check docs --write-baseline check-baseline\.json/m);
});

test('a search index written before a doc changed is reported stale, with the command that rewrites it', () => {
  const { cli, put, doctor } = repo({ 'portable-doc.json': { index: 'search.json' } });
  assert.equal(cli('index', 'docs', '-o', 'search.json').status, 0);
  assert.equal(doctor().by.index.ok, true, JSON.stringify(doctor().by.index));
  put('docs/tides.json', DOC);
  const { index } = doctor().by;
  assert.equal(index.ok, false);
  assert.match(index.detail, /^search\.json is stale: it was not written from the 2 docs in docs as they are now/);
  assert.equal(index.fix, 'npx portable-doc index docs -o search.json');
});

test('a check cache git does not ignore gets the .gitignore line to add', () => {
  const { cli, put, doctor } = repo({ 'portable-doc.json': {} });
  assert.notEqual(cli('check', 'docs', '--cache').status, 2);
  const { cache } = doctor().by;
  assert.equal(cache.ok, false, cache.detail);
  assert.equal(cache.detail, '.portable-doc-cache.json is not git-ignored, so each check --cache run changes the checkout');
  assert.equal(cache.fix, 'add the line .portable-doc-cache.json to .gitignore');
  put('.gitignore', '.portable-doc-cache.json\n');
  assert.equal(doctor().by.cache.ok, true);
});

test('an lsp setting out of range fails the lsp check with the reader\'s message', () => {
  const { doctor } = repo({ 'portable-doc.json': { lsp: { debounceMs: 99999 } } });
  const { lsp } = doctor().by;
  assert.equal(lsp.ok, false);
  assert.match(lsp.detail, /"lsp\.debounceMs" must be a whole number of milliseconds from 0 to 10000/);
  assert.equal(lsp.fix, 'edit portable-doc.json as the message says');
});

test('a clean setup passes every one of these checks and doctor exits 0', () => {
  const { cli, doctor } = repo({
    'portable-doc.json': { baseline: 'check-baseline.json', templates: 'templates', index: 'search.json', lint: { dictionaries: ['words.dic'] }, lsp: { onSave: ['format'], debounceMs: 300 } },
    'check-baseline.json': [],
    'templates/note.json': { title: '{{title}}', blocks: [{ type: 'paragraph', text: 'Written {{date}}.' }] },
    'words.dic': 'harbour\ntide\n',
    '.gitignore': '.portable-doc-cache.json\n',
  });
  assert.equal(cli('hook', 'install').status, 0);
  assert.notEqual(cli('check', 'docs', '--cache').status, 2);
  assert.equal(cli('index', 'docs', '-o', 'search.json').status, 0);
  const { status, checks } = doctor();
  const mine = checks.filter((c) => MORE.includes(c.name));
  assert.deepEqual(mine.map((c) => c.name), MORE);
  for (const c of mine) assert.equal(c.ok, true, `${c.name}: ${c.detail}`);
  // The React build is the one check a test cannot set up: CI builds it, a bare checkout may not have.
  const reactBuilt = reactMissing() === null;
  assert.deepEqual(checks.filter((c) => !c.ok).map((c) => c.name), reactBuilt ? [] : ['react']);
  assert.equal(status, reactBuilt ? 0 : 1);
});
