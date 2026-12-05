// SPDX-License-Identifier: Apache-2.0
// portable-doc config: every setting in effect for a folder, each with the file, shared file, profile or
// default that set it; readConfig's own output stays as it was.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withExtends, withSources } from './config-extends.js';
import { readConfig, readConfigSources } from './config.js';
import { main } from './index.js';
import { RULES } from './lint-core.js';

const made = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

/** A temp git root holding `files`, each name to a JSON value; its real path. */
function repo(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'config-command-')));
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  return dir;
}

/** main(args) run from `dir`. */
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

// The site's file extends a shared file, which extends strict and turns image-alt back to a warning.
const team = () =>
  repo({
    'shared/docs.json': { extends: 'strict', lint: { severity: { 'image-alt': 'warning' }, headingCase: 'title' } },
    'site/portable-doc.json': { extends: '../shared/docs.json', lint: { severity: { 'long-paragraph': 'error' } } },
  });

test('each rule shows the one of file, shared file and profile that set it, and default for the rest', async () => {
  const dir = team();
  const r = await call(dir, ['config', 'site']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  for (const want of [
    'lint.severity.long-paragraph = "error"  (site/portable-doc.json)',
    'lint.severity.image-alt = "warning"  (shared/docs.json)',
    'lint.severity.heading-jump = "error"  (profile:strict)',
    'lint.severity.table-head = "error"  (profile:strict)',
    'lint.severity.bare-url = "warning"  (default)',
    'lint.headingCase = "title"  (shared/docs.json)',
    'lint.maxWords = 150  (default)',
    'budget.sectionWords = 800  (profile:strict)',
    'lsp.debounceMs = 300  (default)',
    'journal = null  (default)',
  ])
    assert.ok(lines.includes(want), `no line ${want}\n${r.stdout}`);
  for (const rule of RULES) assert.equal(lines.filter((l) => l.startsWith(`lint.severity.${rule} = `)).length, 1, `one line for ${rule}`);
});

test('--json gives the same rows as { file, settings }', async () => {
  const dir = team();
  const text = await call(dir, ['config', 'site']);
  const r = await call(dir, ['config', 'site', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.file, 'site/portable-doc.json');
  const row = (key) => out.settings.find((s) => s.key === key);
  assert.deepEqual(row('lint.severity.long-paragraph'), { key: 'lint.severity.long-paragraph', value: 'error', source: 'site/portable-doc.json' });
  assert.deepEqual(row('lint.severity.image-alt'), { key: 'lint.severity.image-alt', value: 'warning', source: 'shared/docs.json' });
  assert.deepEqual(row('lint.severity.heading-jump'), { key: 'lint.severity.heading-jump', value: 'error', source: 'profile:strict' });
  assert.deepEqual(row('lint.severity.bare-url'), { key: 'lint.severity.bare-url', value: 'warning', source: 'default' });
  assert.deepEqual(out.settings.map((s) => `${s.key} = ${JSON.stringify(s.value)}  (${s.source})`), text.stdout.trimEnd().split('\n'));
});

test('--key prints one setting, and an unset or unknown key exits 1', async () => {
  const dir = team();
  const r = await call(dir, ['config', 'site', '--key', 'lint.severity.long-paragraph']);
  assert.deepEqual([r.status, r.stdout], [0, 'lint.severity.long-paragraph = "error"  (site/portable-doc.json)\n']);
  for (const key of ['lint.only', 'budget.docWords', 'lint.nope']) {
    const unset = await call(dir, ['config', 'site', '--key', key]);
    assert.deepEqual([unset.status, unset.stdout], [1, ''], key);
    assert.match(unset.stderr, new RegExp(`${key.replace('.', '\\.')} is unset`));
  }
});

test('with no portable-doc.json it prints the defaults after a note and exits 0', async () => {
  const dir = repo({ 'docs/a.json': { blocks: [] } });
  const r = await call(dir, ['config', 'docs']);
  assert.equal(r.status, 0, r.stderr);
  const [note, ...rows] = r.stdout.trimEnd().split('\n');
  assert.equal(note, 'no portable-doc.json in docs or above it; the defaults:');
  assert.ok(rows.length > RULES.length);
  assert.deepEqual(rows.filter((l) => !l.endsWith('  (default)')), []);
  const json = JSON.parse((await call(dir, ['config', 'docs', '--json'])).stdout);
  assert.equal(json.file, null);
  assert.ok(json.settings.every((s) => s.source === 'default'));
  assert.equal((await call(dir, ['config', 'missing'])).status, 2);
});

test("readConfig's output is unchanged: the same config readConfigSources gives, withExtends the merge withSources gives", () => {
  const dir = team();
  const site = path.join(dir, 'site');
  const { config, sources } = readConfigSources(site);
  assert.deepEqual(readConfig(site), config);
  assert.deepEqual(config.lint, { severity: { 'long-paragraph': 'error', 'image-alt': 'warning', 'heading-jump': 'error', 'link-words': 'error', 'table-head': 'error', 'long-sentence': 'warning', 'heading-case': 'warning' }, headingCase: 'title', sectionEmpty: true, chartCaption: true, headingRepeatsTitle: true, videoCaptions: true, altRedundant: true });
  assert.equal(sources.get('lint.severity.long-paragraph'), path.join(site, 'portable-doc.json'));
  assert.equal(sources.get('lint.headingCase'), path.join(dir, 'shared/docs.json'));
  assert.equal(sources.get('budget.sectionWords'), 'profile:strict');
  const own = { extends: 'relaxed', lint: { maxWords: 40 } };
  assert.deepEqual(withExtends(own, 'own', 'own'), withSources(own, 'own', 'own').data);
  assert.deepEqual([...withSources({ lint: { maxWords: 40 } }, 'own', 'own').sources], [['lint.maxWords', 'own']]);
  assert.equal(readConfig(path.join(dir, 'shared')), null);
});
