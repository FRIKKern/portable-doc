// SPDX-License-Identifier: Apache-2.0
// --config <file> and --config-profile strict|relaxed|<file> on check, lint, watch and report: one run reads
// another portable-doc.json, or merges a profile under the one in effect (its own keys win), without editing it.
// check --profile stays the timing report. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { watchFolder } from './commands/watch.js';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const text = (value) => [{ type: 'text', value }];
// A heading not in sentence case (strict's headingCase), a jump from h2 to h4, and a paragraph of 160 words.
const doc = {
  title: 'Harbour',
  blocks: [
    { type: 'heading', level: 2, content: text('Harbour Rules Today') },
    { type: 'heading', level: 4, content: text('Night berths') },
    { type: 'paragraph', content: text('Boats leave the quiet harbour at noon when tides rise. '.repeat(16).trim()) },
  ],
};

/** A repo whose portable-doc.json turns long-paragraph off, with team/other.json naming a baseline from its own folder. */
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'config-profile-flag-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.mkdirSync(path.join(dir, 'team'));
  fs.writeFileSync(path.join(dir, 'docs', 'harbour.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { ignore: ['long-paragraph'] } }));
  fs.writeFileSync(path.join(dir, 'team', 'other.json'), JSON.stringify({ baseline: 'baseline.json' }));
  return dir;
}

const rule = (name) => new RegExp(`"rule":\\s*"${name}"`);

test('lint: the file turns long-paragraph off; --config-profile strict adds heading-case and the file still wins', async () => {
  const dir = repo();
  const plain = await call(dir, ['lint', 'docs', '--json']);
  assert.equal(plain.status, 1, plain.stderr);
  assert.match(plain.stdout, rule('heading-jump'));
  assert.doesNotMatch(plain.stdout, rule('long-paragraph'));
  assert.doesNotMatch(plain.stdout, rule('heading-case'));
  const strict = await call(dir, ['lint', 'docs', '--json', '--config-profile', 'strict']);
  assert.equal(strict.status, 1, strict.stderr);
  assert.match(strict.stdout, rule('heading-case'));
  assert.doesNotMatch(strict.stdout, rule('long-paragraph'));
  // The file was not edited.
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'portable-doc.json'), 'utf8')), { lint: { ignore: ['long-paragraph'] } });
});

test('--config other.json is read instead of the one found, its baseline from its own folder', async () => {
  const dir = repo();
  const other = await call(dir, ['lint', 'docs', '--json', '--config', 'team/other.json']);
  assert.equal(other.status, 1, other.stderr);
  assert.match(other.stdout, rule('long-paragraph'), 'the found file, which turns it off, is not read');
  const written = await call(dir, ['check', 'docs', '--no-config', '--write-baseline', 'team/baseline.json']);
  assert.ok(fs.existsSync(path.join(dir, 'team', 'baseline.json')), written.stderr);
  const found = await call(dir, ['check', 'docs', '--json']);
  assert.equal(found.status, 1, found.stderr);
  const checked = await call(dir, ['check', 'docs', '--json', '--config', 'team/other.json']);
  assert.equal(checked.status, 0, checked.stderr);
  assert.deepEqual(JSON.parse(checked.stdout).problems, []);
});

test('--config or --config-profile with --no-config, an unknown profile and a missing file each exit 2 naming the cause', async () => {
  const dir = repo();
  for (const command of ['check', 'lint', 'report']) {
    const both = await call(dir, [command, 'docs', '--config', 'team/other.json', '--no-config']);
    assert.equal(both.status, 2, command);
    assert.match(both.stderr, /--config cannot go with --no-config/, command);
    const profiled = await call(dir, [command, 'docs', '--config-profile', 'strict', '--no-config']);
    assert.equal(profiled.status, 2, command);
    assert.match(profiled.stderr, /--config-profile cannot go with --no-config/, command);
  }
  const unknown = await call(dir, ['lint', 'docs', '--config-profile', 'strictest']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /--config-profile strictest is neither strict nor relaxed/);
  const missing = await call(dir, ['check', 'docs', '--config', 'team/missing.json']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--config team\/missing\.json cannot be read/);
});

test('check --profile still prints the timing report alongside --config-profile relaxed', async () => {
  const dir = repo();
  const r = await call(dir, ['check', 'docs', '--profile', '--config-profile', 'relaxed']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^slowest docs:$/m);
  assert.match(r.stdout, /^slowest rules:$/m);
});

test('report honours --config-profile and --config', async () => {
  const dir = repo();
  const plain = await call(dir, ['report', 'docs', '--json']);
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /heading-case/);
  const strict = await call(dir, ['report', 'docs', '--json', '--config-profile', 'strict']);
  assert.equal(strict.status, 0, strict.stderr);
  assert.match(strict.stdout, /heading-case/);
  assert.doesNotMatch(strict.stdout, /long-paragraph/);
  const missing = await call(dir, ['report', 'docs', '--json', '--config', 'team/other.json']);
  assert.equal(missing.status, 2, 'its baseline, team/baseline.json, is not there yet');
  await call(dir, ['check', 'docs', '--no-config', '--write-baseline', 'team/baseline.json']);
  const other = await call(dir, ['report', 'docs', '--json', '--config', 'team/other.json']);
  assert.equal(other.status, 0, other.stderr);
});

test('watch honours --config-profile and --config in its first check', async () => {
  const dir = repo();
  const first = async (opts) => {
    const out = [];
    const back = process.cwd();
    process.chdir(dir);
    try {
      const watch = () => ({ close() {}, on() {} });
      const code = await watchFolder('docs', { json: true, ...opts }, { stdout: (t) => void out.push(t), stderr() {} }, { watch, clock: globalThis, stopped: Promise.resolve() });
      assert.equal(code, 0);
    } finally {
      process.chdir(back);
    }
    return out.join('');
  };
  const strict = await first({ configProfile: 'strict' });
  assert.match(strict, /heading-case/);
  assert.doesNotMatch(strict, /long-paragraph/);
  const other = await first({ config: 'team/other.json' });
  assert.match(other, /long-paragraph/);
  assert.doesNotMatch(other, /heading-case/);
  await assert.rejects(watchFolder('docs', { config: 'team/other.json', noConfig: true }, { stdout() {}, stderr() {} }, { stopped: Promise.resolve() }), /--config cannot go with --no-config/);
});
