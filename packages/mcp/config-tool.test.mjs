// SPDX-License-Identifier: Apache-2.0
// The config tool: the effective settings of a portable-doc.json and the files it extends, each with
// its source, as portable-doc config --json gives them for the same files written to a folder.
// Synthetic configs; each folder is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-config-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const call = (args) => callTool({}, 'config', args).then((r) => r.structuredContent);

let n = 0;
/** portable-doc config --json run in a fresh folder holding `config` as portable-doc.json and each of `files` at its path: { status, out, err }. */
async function cliConfig(config, files = {}) {
  const dir = path.join(tmp, `folder-${n++}`);
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  for (const [file, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
  }
  const r = { out: '', err: '' };
  const io = { stdout: (t) => void (r.out += t), stderr: (t) => void (r.err += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['config', '--json'], io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const CONFIG = { extends: './shared.json', lint: { maxWords: 120 }, templates: 'templates/' };
const SHARED = { extends: 'strict', lint: { headingCase: 'title' }, exclude: ['drafts/**'], baseline: 'team/baseline.json' };

test('config is listed, local, read-only and idempotent, and takes config and files', () => {
  const tool = TOOLS.find((t) => t.name === 'config');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['config', 'files']);
  assert.deepEqual(tool.inputSchema.required, ['config']);
});

test('a config extending "./shared.json", which extends strict, gives the settings portable-doc config --json gives, with sources', async () => {
  const reply = await call({ config: CONFIG, files: { './shared.json': SHARED } });
  assert.deepEqual(reply.errors, []);
  const cli = await cliConfig(CONFIG, { 'shared.json': SHARED });
  assert.equal(cli.status, 0, cli.err);
  assert.deepEqual(reply.settings, JSON.parse(cli.out).settings);
  const row = (key) => reply.settings.find((r) => r.key === key);
  assert.deepEqual(row('lint.maxWords'), { key: 'lint.maxWords', value: 120, source: 'portable-doc.json' });
  assert.deepEqual(row('lint.headingCase'), { key: 'lint.headingCase', value: 'title', source: 'shared.json' });
  assert.deepEqual(row('lint.severity.heading-jump'), { key: 'lint.severity.heading-jump', value: 'error', source: 'profile:strict' });
  assert.deepEqual(row('budget.sectionWords'), { key: 'budget.sectionWords', value: 800, source: 'profile:strict' });
  assert.deepEqual(row('exclude'), { key: 'exclude', value: ['drafts/**'], source: 'shared.json' });
  assert.deepEqual(row('templates'), { key: 'templates', value: 'templates', source: 'portable-doc.json' });
  assert.equal(row('lint.severity.long-paragraph').source, 'default');
});

test('a shared file in a folder: its paths and its own extends are taken from that folder, as the CLI takes them', async () => {
  const config = { extends: 'team/docs.json' };
  const files = { 'team/docs.json': { extends: '../base.json', baseline: 'baseline.json' }, 'base.json': { extends: 'relaxed', lint: { maxSentenceWords: 30 } } };
  const reply = await call({ config, files });
  assert.deepEqual(reply.errors, []);
  const cli = await cliConfig(config, files);
  assert.equal(cli.status, 0, cli.err);
  assert.deepEqual(reply.settings, JSON.parse(cli.out).settings);
  assert.deepEqual(reply.settings.find((r) => r.key === 'baseline'), { key: 'baseline', value: 'team/baseline.json', source: 'team/docs.json' });
  assert.equal(reply.settings.find((r) => r.key === 'lint.maxSentenceWords').source, 'base.json');
});

test('no extends: the config\'s own keys and the defaults, as the CLI gives them', async () => {
  const config = { lint: { severity: { 'image-alt': 'off' } } };
  const reply = await call({ config });
  const cli = await cliConfig(config);
  assert.deepEqual(reply, { settings: JSON.parse(cli.out).settings, errors: [] });
});

test('an extended file missing from files is an error naming it, and no settings', async () => {
  const reply = await call({ config: { extends: './team.json' }, files: { 'other.json': {} } });
  assert.deepEqual(reply.settings, []);
  assert.equal(reply.errors.length, 1);
  assert.match(reply.errors[0].message, /^portable-doc\.json: extends \.\/team\.json is not in files/);
  assert.match(reply.errors[0].message, /files\["team\.json"\]/);
});

test('an unknown key is the reader\'s own error, naming the closest key as near', async () => {
  const config = { lnit: { maxWords: 120 } };
  const reply = await call({ config });
  assert.deepEqual(reply.settings, []);
  assert.equal(reply.errors.length, 1);
  assert.equal(reply.errors[0].near, 'lint');
  assert.match(reply.errors[0].message, /^portable-doc\.json: unknown key "lnit"/);
  const cli = await cliConfig(config);
  assert.equal(cli.status, 2);
  assert.ok(cli.err.includes(reply.errors[0].message), cli.err);
  const shared = await call({ config: { extends: 'shared.json' }, files: { 'shared.json': { lint: { maxWrods: 9 } } } });
  assert.equal(shared.errors[0].near, 'maxWords');
  assert.match(shared.errors[0].message, /^shared\.json: unknown key "lint\.maxWrods"/);
});

test('a cycle is reported as the config reader reports it', async () => {
  const config = { extends: './shared.json' };
  const files = { 'shared.json': { extends: './portable-doc.json' } };
  const reply = await call({ config, files });
  assert.deepEqual(reply.settings, []);
  assert.match(reply.errors[0].message, /^portable-doc\.json: extends makes a cycle: portable-doc\.json -> shared\.json -> portable-doc\.json$/);
  const cli = await cliConfig(config, files);
  assert.equal(cli.status, 2);
  assert.ok(cli.err.includes(reply.errors[0].message), cli.err);
});

test('files that is not an object is InvalidParams', async () => {
  await assert.rejects(call({ config: {}, files: ['shared.json'] }), (e) => /files must be an object/.test(e.message));
});
