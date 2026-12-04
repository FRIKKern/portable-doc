// SPDX-License-Identifier: Apache-2.0
// A portable-doc.json in a subfolder layers over the one above it: check reads each doc with its own folder's
// settings, "root": true stops the walk up, and each file's paths stay from its own folder.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { globBelow, readConfig, readConfigSources } from './config.js';
import { main } from './index.js';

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

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
// A 30-word paragraph (long-paragraph under maxWords 20, not under the default) and one with two words a team may ban.
const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: words(30) }] }, { type: 'paragraph', content: [{ type: 'text', value: 'Send an e-mail about the colour.' }] }] };

/** A temp git root holding `files`, each name to a JSON value; its real path. */
function repo(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nested-config-')));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  return dir;
}

const root = { lint: { maxWords: 20, severity: { 'long-paragraph': 'warning' }, terms: { 'e-mail': 'email' } } };
const api = { lint: { severity: { 'long-paragraph': 'error' }, terms: 'terms.json' }, exclude: ['old/**'] };
const files = {
  'portable-doc.json': root,
  'guide.json': doc,
  'api/portable-doc.json': api,
  'api/terms.json': { colour: 'color' },
  'api/ref.json': doc,
  'api/deep/more.json': doc,
  'api/old/gone.json': doc,
  'lone/portable-doc.json': { root: true, lint: { terms: { colour: 'color' } } },
  'lone/page.json': doc,
};

const rowsOf = (rows, file) => rows.filter((r) => r.file === file && r.check === 'lint').map((r) => `${r.rule}:${r.severity ?? ''}`).sort();

test('one check run gives api docs the api rules and the rest the root ones', async () => {
  const dir = repo(files);
  const r = await call(dir, ['check', '.', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout);
  // Root docs: the root's warning and its one term.
  assert.deepEqual(rowsOf(rows, 'guide.json'), ['long-paragraph:warning', 'terms:']);
  // api docs, and those in its subfolders: the error, the root's maxWords and term, and api's own term from its own folder's terms.json.
  for (const file of [path.join('api', 'ref.json'), path.join('api', 'deep', 'more.json')]) assert.deepEqual(rowsOf(rows, file), ['long-paragraph:error', 'terms:', 'terms:'], file);
  // api's exclude, from api's folder, leaves its old docs out of the walk from the root.
  assert.equal(rows.some((p) => p.file.includes('gone')), false);
  // "root": true: lone ignores the root file, so no maxWords 20 and no e-mail term, only its own.
  assert.deepEqual(rowsOf(rows, path.join('lone', 'page.json')), ['terms:']);
  assert.match(rows.find((p) => p.file === path.join('lone', 'page.json')).message, /colou?r/);
});

test('the layered config: nearer keys win, terms merge, paths from each file, sources name each file', () => {
  const dir = repo(files);
  const { config, sources } = readConfigSources(path.join(dir, 'api', 'deep'));
  assert.equal(config.file, path.join(dir, 'api', 'portable-doc.json'));
  assert.equal(config.dir, path.join(dir, 'api'));
  assert.deepEqual(config.layers, [path.join(dir, 'portable-doc.json')]);
  assert.equal(config.lint.maxWords, 20);
  assert.deepEqual(config.lint.severity, { 'long-paragraph': 'error' });
  assert.deepEqual(config.lint.terms, { colour: 'color', 'e-mail': 'email' });
  assert.equal(sources.get('lint.severity.long-paragraph'), path.join(dir, 'api', 'portable-doc.json'));
  assert.equal(sources.get('lint.maxWords'), path.join(dir, 'portable-doc.json'));
  // Outside api the root file alone, as before.
  assert.deepEqual(readConfig(dir).layers, []);
  assert.deepEqual(readConfig(dir).lint.severity, { 'long-paragraph': 'warning' });
  assert.deepEqual(readConfig(path.join(dir, 'lone')).layers, []);
});

test('a farther file\'s globs move to the nearer folder; "root" must be true or false', () => {
  const dir = repo({ 'portable-doc.json': { exclude: ['api/drafts/**', '**/tmp', 'web/**', 'api'] }, 'api/portable-doc.json': { exclude: ['old/**'] } });
  assert.deepEqual(readConfig(path.join(dir, 'api')).exclude, ['old/**', 'drafts/**', '**/tmp', '**']);
  assert.equal(globBelow('*/ref/**', ['api']), 'ref/**');
  assert.equal(globBelow('api/', ['api'], '.'), '.');
  fs.writeFileSync(path.join(dir, 'api', 'portable-doc.json'), JSON.stringify({ root: 'yes' }));
  assert.throws(() => readConfig(path.join(dir, 'api')), /"root" must be true or false/);
});
