// SPDX-License-Identifier: Apache-2.0
// doctor --fix repairs what doctor finds through each owning command's code, one line a step, and refuses
// to write over a file that is not ours (a foreign hook) without --yes or to drop an unknown config key.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-doctor-fix-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
let n = 0;

/** A fresh git repo with nothing set up but an empty .vscode folder (so the editor check looks). */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, '.vscode'), { recursive: true });
  execFileSync('git', ['-C', dir, 'init', '-q'], { env });
  const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
  const at = (rel) => path.join(dir, rel);
  const json = (...args) => {
    const r = cli('doctor', ...args, '--json');
    assert.notEqual(r.status, 2, r.stderr);
    return { ...r, out: JSON.parse(r.stdout) };
  };
  return { dir, cli, at, json };
}

// The React build is the one check doctor --fix has no repair for: CI builds it, a bare checkout may not have.
const failing = (checks) => checks.filter((c) => !c.ok && c.name !== 'react').map((c) => `${c.name}: ${c.detail}`);

test('in a repo with nothing set up, doctor --fix writes the config, the hook, the editor setting and a starter doc, and a second doctor finds nothing', () => {
  const { cli, at, json } = repo();
  assert.ok(failing(json().out.checks).length >= 4);
  const r = cli('doctor', '--fix');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    'config: wrote portable-doc.json',
    'hook: wrote .git/hooks/pre-commit',
    'editor: wrote .vscode/settings.json',
    'doc: wrote docs/index.json',
  ]);
  for (const file of ['portable-doc.json', 'portable-doc.schema.json', '.vscode/settings.json', 'docs/index.json']) assert.ok(fs.existsSync(at(file)), file);
  assert.match(fs.readFileSync(at('.git/hooks/pre-commit'), 'utf8'), /portable-doc/);
  assert.deepEqual(failing(json().out.checks), []);
  assert.equal(cli('doctor', '--fix').stdout, 'nothing to fix: doctor finds no problem it has a repair for\n');
});

test('a configured baseline that is missing is written by check --write-baseline, and a templates folder is made', () => {
  const { cli, at } = repo();
  fs.writeFileSync(at('portable-doc.json'), JSON.stringify({ baseline: 'baseline.json', templates: 'templates' }));
  fs.mkdirSync(at('docs'));
  fs.writeFileSync(at('docs/harbour.json'), JSON.stringify({ title: 'Harbour', blocks: [{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'heading', level: 3, text: 'Too deep' }] }));
  const r = cli('doctor', '--fix', '--only', 'baseline');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^baseline: wrote baseline\.json$/m);
  assert.match(r.stdout, /^templates: skipped templates \(--only baseline\)$/m);
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(at('baseline.json'), 'utf8'))));
  assert.ok(!fs.existsSync(at('templates')));
  assert.equal(cli('doctor', '--fix', '--only', 'templates').status, 0);
  assert.ok(fs.statSync(at('templates')).isDirectory());
});

test('a baseline, templates or journal path outside the repo, by .., an absolute path or a link, is refused even with --yes, and nothing is written there', () => {
  const away = path.join(tmp, 'away');
  fs.mkdirSync(away, { recursive: true });
  fs.writeFileSync(path.join(away, 'kept.json'), 'not a baseline\n');
  const cases = [
    ['baseline', '../escape-baseline.json', path.join(tmp, 'escape-baseline.json')],
    ['templates', '../escape-templates', path.join(tmp, 'escape-templates')],
    ['journal', '../escape-journal', path.join(tmp, 'escape-journal')],
    ['baseline', '../away/kept.json', path.join(away, 'kept.json')],
    // An absolute baseline is read from the repo folder (path.join, as check does), so templates and journal name one.
    ['templates', path.join(away, 'absolute-templates'), path.join(away, 'absolute-templates')],
    ['journal', path.join(away, 'absolute-journal'), path.join(away, 'absolute-journal')],
    ['templates', 'out/templates', path.join(away, 'templates')],
    ['journal', 'out/journal/2026', path.join(away, 'journal')],
    ['baseline', 'out/baseline.json', path.join(away, 'baseline.json')],
    ['baseline', 'dangling.json', path.join(away, 'dangling.json')],
  ];
  for (const [key, value, there] of cases) {
    const { cli, at } = repo();
    fs.symlinkSync(away, at('out'));
    fs.symlinkSync(path.join(away, 'dangling.json'), at('dangling.json'));
    fs.writeFileSync(at('portable-doc.json'), JSON.stringify({ [key]: value }));
    const r = cli('doctor', '--fix', '--yes');
    assert.equal(r.status, 1, `${key} ${value}: ${r.stderr}`);
    assert.match(r.stderr, new RegExp(`^${key}: refused .+ \\(is outside the repo; nothing is written there: edit "${key}" in portable-doc\\.json\\)$`, 'm'), value);
    if (there.endsWith('kept.json')) assert.equal(fs.readFileSync(there, 'utf8'), 'not a baseline\n');
    else assert.ok(!fs.existsSync(there), `${value} wrote ${there}`);
  }
});

test("a baseline or journal path in the repo's .git folder is refused even with --yes", () => {
  for (const [key, value] of [['baseline', '.git/hooks/pre-commit'], ['journal', '.git/hooks/pre-push']]) {
    const { cli, at } = repo();
    fs.writeFileSync(at('portable-doc.json'), JSON.stringify({ [key]: value }));
    const r = cli('doctor', '--fix', '--yes', '--only', key);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, new RegExp(`^${key}: refused .+ \\(is in the repo's \\.git folder; nothing is written there: edit "${key}" in portable-doc\\.json\\)$`, 'm'));
    assert.ok(!fs.existsSync(at(value)), value);
  }
});

test('a file at the baseline path that is not a baseline is refused without --yes and kept byte for byte', () => {
  const { cli, at } = repo();
  fs.writeFileSync(at('portable-doc.json'), JSON.stringify({ baseline: 'notes.json' }));
  fs.writeFileSync(at('notes.json'), 'my notes\n');
  const r = cli('doctor', '--fix', '--only', 'baseline');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^baseline: refused notes\.json \(is there and is not a baseline; --yes writes one over it\)$/m);
  assert.equal(fs.readFileSync(at('notes.json'), 'utf8'), 'my notes\n');
});

test('--dry-run prints the steps and writes nothing', () => {
  const { dir, cli } = repo();
  const before = fs.readdirSync(dir).sort();
  const r = cli('doctor', '--fix', '--dry-run');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^config: would write portable-doc\.json$/m);
  assert.match(r.stdout, /^hook: would write \.git\/hooks\/pre-commit$/m);
  assert.deepEqual(fs.readdirSync(dir).sort(), before);
  assert.ok(!fs.existsSync(path.join(dir, '.git', 'hooks', 'pre-commit')));
  assert.deepEqual(fs.readdirSync(path.join(dir, '.vscode')), []);
});

test('a pre-commit hook not ours is refused without --yes and kept; --yes adds ours to its end', () => {
  const { cli, at } = repo();
  const foreign = '#!/bin/sh\necho lint first\n';
  fs.mkdirSync(at('.git/hooks'), { recursive: true });
  fs.writeFileSync(at('.git/hooks/pre-commit'), foreign);
  const r = cli('doctor', '--fix', '--only', 'hook');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^hook: refused \.git\/hooks\/pre-commit \(a pre-commit hook not ours is there; --yes adds ours to its end\)$/m);
  assert.equal(fs.readFileSync(at('.git/hooks/pre-commit'), 'utf8'), foreign);
  assert.equal(cli('doctor', '--fix', '--only', 'hook', '--yes').status, 0);
  const text = fs.readFileSync(at('.git/hooks/pre-commit'), 'utf8');
  assert.ok(text.startsWith(foreign) && /portable-doc/.test(text.slice(foreign.length)), text);
});

test('an unknown config key is kept and shown with its closest known key', () => {
  const { cli, at } = repo();
  const config = '{ "lnt": { "ignore": [] } }\n';
  fs.writeFileSync(at('portable-doc.json'), config);
  const r = cli('doctor', '--fix', '--only', 'config');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^config: refused portable-doc\.json \(unknown key "lnt" is kept, never removed; the closest known key is "lint": rename it by hand\)$/m);
  assert.equal(fs.readFileSync(at('portable-doc.json'), 'utf8'), config);
});

test('--json lists the steps, and the checks as they are after them', () => {
  const { json } = repo();
  const { status, out } = json('--fix');
  assert.equal(status, 0);
  assert.deepEqual(Object.keys(out), ['steps', 'checks']);
  assert.deepEqual(out.steps.map((s) => [s.step, s.done]), [['config', 'wrote'], ['hook', 'wrote'], ['editor', 'wrote'], ['doc', 'wrote']]);
  for (const s of out.steps) assert.deepEqual(Object.keys(s), ['step', 'file', 'done', 'why']);
  assert.deepEqual(failing(out.checks), []);
});

test('--dry-run, --only and --yes go with --fix, and --only names a step', () => {
  const { cli } = repo();
  for (const args of [['--dry-run'], ['--only', 'hook'], ['--yes']]) assert.match(cli('doctor', ...args).stderr, /goes with --fix/);
  const r = cli('doctor', '--fix', '--only', 'nope');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--only names a step: config, hook, editor, doc, baseline, templates, journal/);
});
