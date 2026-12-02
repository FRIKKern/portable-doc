// SPDX-License-Identifier: Apache-2.0
// doctor checks a repo's setup in one run: each check ok, or a problem with the command that fixes it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from './index.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-doctor-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git doctor and hook spawn: no user or system config (no core.hooksPath), and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete process.env[name];
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp });

const valid = { title: 'Harbour', blocks: [{ type: 'paragraph', text: 'Read the tides.' }] };
let n = 0;
/** A fresh git repo holding docs/index.json, a valid doc, and no config or hook. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  execFileSync('git', ['-C', dir, 'init', '-q']);
  fs.writeFileSync(path.join(dir, 'docs', 'index.json'), JSON.stringify(valid));
  return dir;
}

async function doctor(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['doctor', ...args], io);
  return r;
}

const line = (out, name) => out.split('\n').find((l) => l.split(' ')[1] === `${name}:`);

test('with no config and no hook, doctor prints both problems with the command that fixes each, and exits 1', async () => {
  const dir = repo();
  const r = await doctor([dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(line(r.stdout, 'config'), `problem config: no portable-doc.json from here up to the git root; fix: echo '{ "lint": {}, "exclude": [] }' > portable-doc.json`);
  assert.equal(line(r.stdout, 'hook'), 'problem hook: not installed: .git/hooks/pre-commit; fix: npx portable-doc hook install');
  assert.equal(line(r.stdout, 'docs'), 'ok docs: 1 doc, 0 failing validate');
  assert.equal(r.stdout.trimEnd().split('\n').length, 6);
});

test('after hook install and a valid portable-doc.json, every check passes and doctor exits 0', async () => {
  const dir = repo();
  const installed = spawnSync(process.execPath, [bin, 'hook', 'install'], { cwd: dir, encoding: 'utf8' });
  assert.equal(installed.status, 0, installed.stderr);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "lint": {}, "exclude": [] }\n');
  const r = await doctor([dir]);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(r.stdout.trimEnd().split('\n').map((l) => l.split(' ')[0]), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
  assert.equal(line(r.stdout, 'hook'), 'ok hook: installed: .git/hooks/pre-commit');
});

test('--json lists every check with name, ok, detail and fix, fix null where it passed', async () => {
  const dir = repo();
  const r = await doctor([dir, '--json']);
  assert.equal(r.status, 1);
  const { checks } = JSON.parse(r.stdout);
  assert.deepEqual(checks.map((c) => c.name), ['node', 'config', 'hook', 'editor', 'react', 'docs']);
  for (const c of checks) assert.deepEqual(Object.keys(c), ['name', 'ok', 'detail', 'fix']);
  assert.deepEqual(checks.filter((c) => !c.ok).map((c) => [c.name, c.fix]), [
    ['config', `echo '{ "lint": {}, "exclude": [] }' > portable-doc.json`],
    ['hook', 'npx portable-doc hook install'],
  ]);
  assert.ok(checks.filter((c) => c.ok).every((c) => c.fix === null));
});

test("a portable-doc.json with an unknown key is reported with the config reader's message", async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "lnt": {} }\n');
  const r = await doctor([dir]);
  assert.equal(r.status, 1);
  assert.match(line(r.stdout, 'config'), /^problem config: \S*portable-doc\.json: unknown key "lnt"; the keys: lint, exclude, format; fix: edit portable-doc\.json as the detail says$/);
});

test('a .vscode folder without the schema mapping, and a doc failing validate, are problems with their fixes', async () => {
  const dir = repo();
  fs.mkdirSync(path.join(dir, '.vscode'));
  fs.writeFileSync(path.join(dir, '.vscode', 'settings.json'), '{\n  // editor\n  "editor.tabSize": 2,\n}\n');
  fs.writeFileSync(path.join(dir, 'docs', 'broken.json'), JSON.stringify({ blocks: [{ type: 'nope' }] }));
  const r = await doctor([dir]);
  assert.match(line(r.stdout, 'editor'), /^problem editor: \.vscode\/settings\.json maps neither \*\.pdoc\.json nor docs\/ to a schema; fix: npx portable-doc schema -o portable-doc\.schema\.json, then add /);
  assert.equal(line(r.stdout, 'docs'), 'problem docs: 2 docs, 1 failing validate; fix: npx portable-doc validate docs');
  fs.writeFileSync(path.join(dir, '.vscode', 'settings.json'), JSON.stringify({ 'json.schemas': [{ fileMatch: ['**/*.pdoc.json'], url: './portable-doc.schema.json' }] }));
  assert.equal(line((await doctor([dir])).stdout, 'editor'), 'ok editor: .vscode/settings.json maps **/*.pdoc.json to ./portable-doc.schema.json');
});
