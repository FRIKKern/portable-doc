// SPDX-License-Identifier: Apache-2.0
// init sets a repo up in one step: portable-doc.json, the pre-commit hook, the editor's schema setting and
// a starter doc; a second run skips each step, and an existing settings.json keeps its other keys.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readConfig } from './config.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-init-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
let n = 0;

function repo({ git = true } = {}) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  if (git) execFileSync('git', ['-C', dir, 'init', '-q'], { env });
  const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
  const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
  return { dir, cli, read, init: (...args) => cli('init', ...args) };
}

test('init --docs docs writes a config the reader takes, a hook that calls portable-doc, the schema setting and a starter doc that validates', () => {
  const { dir, cli, read, init } = repo();
  const r = init('--docs', 'docs');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'config: wrote portable-doc.json\nhook: wrote .git/hooks/pre-commit\nschema: wrote portable-doc.schema.json\nconfig-schema: wrote portable-doc.config.schema.json\neditor: wrote .vscode/settings.json\ndoc: wrote docs/index.json\n');
  const config = readConfig(dir);
  assert.deepEqual([config.lint, config.exclude, config.format], [{}, [], { canonical: false }]);
  const hook = read('.git/hooks/pre-commit');
  assert.match(hook, /^#!\/bin\/sh\n[\s\S]*npx portable-doc check --staged/);
  assert.ok(fs.statSync(path.join(dir, '.git/hooks/pre-commit')).mode & 0o100, 'the hook is executable');
  const configEntry = { fileMatch: ['portable-doc.json'], url: './portable-doc.config.schema.json' };
  assert.deepEqual(JSON.parse(read('.vscode/settings.json')), { 'json.schemas': [{ fileMatch: ['docs/**/*.json'], url: './portable-doc.schema.json' }, configEntry] });
  assert.equal(JSON.parse(read('portable-doc.schema.json')).title, 'PortableDoc document');
  assert.equal(JSON.parse(read('portable-doc.config.schema.json')).title, 'portable-doc.json');
  const v = cli('validate', 'docs/index.json');
  assert.equal(v.status, 0, v.stdout + v.stderr);
});

test('a second run skips every step and changes nothing', () => {
  const { dir, read, init } = repo();
  assert.equal(init().status, 0);
  const files = ['portable-doc.json', '.git/hooks/pre-commit', 'portable-doc.schema.json', 'portable-doc.config.schema.json', '.vscode/settings.json', 'docs/index.json'];
  const before = files.map(read);
  const r = init('--json');
  assert.equal(r.status, 0, r.stderr);
  const { steps } = JSON.parse(r.stdout);
  assert.deepEqual(steps.map((s) => [s.step, s.done]), ['config', 'hook', 'schema', 'config-schema', 'editor', 'doc'].map((s) => [s, 'skipped']));
  for (const s of steps) assert.ok(s.why, `${s.step} says why it skipped`);
  assert.deepEqual(files.map(read), before);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'docs')), ['index.json']);
});

test('an existing settings.json keeps its other keys; one that is not plain JSON is refused, untouched', () => {
  const kept = repo();
  fs.mkdirSync(path.join(kept.dir, '.vscode'));
  const other = { fileMatch: ['*.foo'], url: './foo.json' };
  fs.writeFileSync(path.join(kept.dir, '.vscode/settings.json'), JSON.stringify({ 'editor.tabSize': 2, 'json.schemas': [other] }));
  assert.equal(kept.init('--docs', 'content').status, 0);
  assert.deepEqual(JSON.parse(kept.read('.vscode/settings.json')), { 'editor.tabSize': 2, 'json.schemas': [other, { fileMatch: ['content/**/*.json'], url: './portable-doc.schema.json' }, { fileMatch: ['portable-doc.json'], url: './portable-doc.config.schema.json' }] });
  assert.ok(fs.existsSync(path.join(kept.dir, 'content/index.json')));

  const jsonc = repo();
  fs.mkdirSync(path.join(jsonc.dir, '.vscode'));
  const text = '{\n  // tabs\n  "editor.tabSize": 2,\n}\n';
  fs.writeFileSync(path.join(jsonc.dir, '.vscode/settings.json'), text);
  const r = jsonc.init();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^editor: refused \.vscode\/settings\.json \(not plain JSON/);
  assert.equal(jsonc.read('.vscode/settings.json'), text);
});

test('--no-hook skips the hook; a hook not ours is left alone, and --yes adds ours to its end', () => {
  const plain = repo();
  const r = plain.init('--no-hook', '--json');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!JSON.parse(r.stdout).steps.some((s) => s.step === 'hook'));
  assert.ok(!fs.existsSync(path.join(plain.dir, '.git/hooks/pre-commit')));

  const theirs = repo();
  const file = path.join(theirs.dir, '.git/hooks/pre-commit');
  fs.writeFileSync(file, '#!/bin/sh\nmake lint\n');
  assert.match(theirs.init().stdout, /^hook: skipped \.git\/hooks\/pre-commit \(a pre-commit hook not ours/m);
  assert.equal(fs.readFileSync(file, 'utf8'), '#!/bin/sh\nmake lint\n');
  assert.match(theirs.init('--yes').stdout, /^hook: wrote /m);
  assert.match(fs.readFileSync(file, 'utf8'), /^#!\/bin\/sh\nmake lint\n\n# >>> portable-doc[\s\S]*npx portable-doc check --staged/);
});

test('outside git the hook step skips; --docs outside the folder and "-" are usage errors', () => {
  const { dir, init } = repo({ git: false });
  const r = init();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^hook: skipped \(not in a git checkout\)$/m);
  assert.equal(init('--docs', '../elsewhere').status, 2);
  assert.equal(init('-').status, 2);
  assert.ok(!fs.existsSync(path.join(dir, '..', 'elsewhere')));
});
