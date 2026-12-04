// SPDX-License-Identifier: Apache-2.0
// --config <file> and --config-profile <profile> on check, lint, watch and report: another portable-doc.json, or a
// profile merged under the config, for one run, the file's own keys still winning; check --profile stays the timing report.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { watchFolder } from './commands/watch.js';
import { main } from './index.js';

// A git root whose portable-doc.json turns long-paragraph off. Its doc has a title-case heading (heading-case
// under strict's sentence case) and a 200-word paragraph of short sentences (long-paragraph, nothing else).
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'config-profile-flag-')));
fs.mkdirSync(path.join(root, '.git'));
fs.mkdirSync(path.join(root, 'docs'));
fs.mkdirSync(path.join(root, 'configs'));
const write = (name, value) => fs.writeFileSync(path.join(root, name), JSON.stringify(value));
const text = (value) => [{ type: 'text', value }];
write('portable-doc.json', { lint: { severity: { 'long-paragraph': 'off' } } });
write('docs/a.json', { blocks: [{ type: 'heading', level: 1, content: text('Install The Tool') }, { type: 'paragraph', content: text('Boats leave at noon. '.repeat(50).trim()) }] });
// Another config, in its own folder: sentence case, and a baseline named from that folder.
write('configs/other.json', { lint: { headingCase: 'sentence' }, baseline: 'base.json' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const rules = (out) => [...out.matchAll(/: (?:(?:error|warning) )?(?:lint )?([a-z-]+) at /g)].map((m) => m[1]).sort();

// The baseline other.json names holds the long-paragraph problem, written with no config at all.
assert.equal((await call(['check', 'docs', '--no-config', '--write-baseline', 'configs/base.json'])).status, 0);
assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'configs/base.json'), 'utf8')).map((e) => e.rule), ['long-paragraph']);

test('the folder config turns long-paragraph off; --config-profile strict adds what strict sets and the file still wins', async () => {
  for (const command of ['check', 'lint']) {
    const own = await call([command, 'docs']);
    assert.deepEqual([own.status, rules(own.stdout)], [0, []], own.stderr);
    const strict = await call([command, 'docs', '--config-profile', 'strict']);
    assert.deepEqual(rules(strict.stdout), ['heading-case'], `${command}: ${strict.stdout}${strict.stderr}`);
    // strict's own severity shows: heading-case a warning, as strict sets it.
    assert.match(strict.stdout, /warning (?:lint )?heading-case at /);
  }
  // The portable-doc.json on disk is never written.
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'portable-doc.json'), 'utf8')), { lint: { severity: { 'long-paragraph': 'off' } } });
});

test('--config reads that file instead, its baseline from its own folder', async () => {
  const r = await call(['check', 'docs', '--config', 'configs/other.json', '--json']);
  const out = JSON.parse(r.stdout);
  assert.deepEqual([r.status, out.problems.map((p) => p.rule), out.baselined], [1, ['heading-case'], 1], r.stderr);
  const lint = await call(['lint', 'docs', '--config', 'configs/other.json']);
  assert.deepEqual(rules(lint.stdout), ['heading-case', 'long-paragraph']);
  const report = JSON.parse((await call(['report', 'docs', '--json', '--config', 'configs/other.json'])).stdout);
  assert.deepEqual([report.docs[0].problems.map((p) => p.rule), report.docs[0].baselined], [['heading-case'], 1]);
  const strict = JSON.parse((await call(['report', 'docs', '--json', '--config-profile', 'strict'])).stdout);
  assert.deepEqual(strict.docs[0].problems.map((p) => p.rule), ['heading-case']);
});

test('a clash, an unknown profile and a file that cannot be read each exit 2 naming the cause', async () => {
  const cases = [
    [['check', 'docs', '--config', 'configs/other.json', '--no-config'], /--config cannot go with --no-config/],
    [['lint', 'docs', '--config-profile', 'strict', '--no-config'], /--config-profile cannot go with --no-config/],
    [['report', 'docs', '--config-profile', 'strcit'], /--config-profile "?strcit"? is neither relaxed nor strict nor a file it can read/],
    [['check', 'docs', '--config', 'missing.json'], /--config "?missing\.json"? cannot be read/],
    [['lint', 'docs', '--config-profile', 'nowhere.json'], /--config-profile "?nowhere\.json"? is neither relaxed nor strict/],
  ];
  for (const [args, cause] of cases) {
    const r = await call(args);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, cause);
  }
});

test('check --profile is still the timing report beside --config-profile relaxed', async () => {
  const r = await call(['check', 'docs', '--profile', '--config-profile', 'relaxed']);
  assert.deepEqual([r.status, rules(r.stdout)], [0, []], r.stderr);
  assert.match(r.stdout, /slowest docs:/);
});

test('a shared portable-doc.json as --config-profile goes under the folder config', async () => {
  write('configs/team.json', { lint: { headingCase: 'sentence', severity: { 'long-paragraph': 'error' } } });
  assert.deepEqual(rules((await call(['lint', 'docs', '--config-profile', 'configs/team.json'])).stdout), ['heading-case']);
});

test('watch takes both flags', async () => {
  const back = process.cwd();
  process.chdir(root);
  const watchWith = async (opts) => {
    let out = '';
    const watch = () => ({ close() {}, on() {} });
    const code = await watchFolder('docs', opts, { stdout: (t) => void (out += t), stderr() {} }, { watch, clock: { setTimeout() {}, clearTimeout() {} }, stopped: Promise.resolve() });
    return { code, out };
  };
  try {
    assert.deepEqual(rules((await watchWith({ configProfile: 'strict' })).out), ['heading-case']);
    assert.deepEqual(rules((await watchWith({ configFile: 'configs/other.json' })).out), ['heading-case', 'long-paragraph']);
    await assert.rejects(watchWith({ configFile: 'configs/other.json', noConfig: true }), /--config cannot go with --no-config/);
  } finally {
    process.chdir(back);
  }
  fs.rmSync(root, { recursive: true });
});
