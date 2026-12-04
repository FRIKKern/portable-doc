// SPDX-License-Identifier: Apache-2.0
// translations [folder] pairs source docs with their translations and lists the missing, incomplete
// and stale ones. Each folder and repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-translations-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that translations spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: empty,
  GIT_CEILING_DIRECTORIES: tmp,
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
});

async function call(...args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['translations', ...args], io);
  return r;
}

const h = (id, level, text) => ({ ...(id ? { id } : {}), type: 'heading', level, text });
const p = (text) => ({ type: 'paragraph', text });
const doc = (title, ...blocks) => ({ title, blocks });
let n = 0;
/** A fresh folder holding `files`, name to doc. */
function folder(files) {
  const dir = path.join(tmp, `docs-${n++}`);
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return dir;
}

const GUIDE = doc('Guide', h('setup', 2, 'Setup'), p('Set it up.'), h('tides', 2, 'Tides'), p('Read the tides.'));
const DOCK = doc('Dock', h(null, 2, 'Fuel'), p('Diesel at six.'));
const SUFFIXED = {
  'guide.json': GUIDE,
  'guide.nb.json': doc('Guide', h('setup', 2, 'Oppsett'), p('Sett det opp.')),
  'dock.json': DOCK,
  'dock.de.json': doc('Dock', h(null, 2, 'Treibstoff'), p('Diesel um sechs.')),
  'dock.nb.json': doc('Dock', h(null, 2, 'Drivstoff'), p('Diesel klokka seks.'), h(null, 3, 'Priser')),
};

test('a missing translation and the sections one lacks or has extra are problems, by id else by place', async () => {
  const r = await call(folder(SUFFIXED), '--json');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.languages, [
    { lang: 'de', done: 1, missing: 1, incomplete: 0, stale: 0 },
    { lang: 'nb', done: 0, missing: 0, incomplete: 2, stale: 0 },
  ]);
  assert.deepEqual(out.problems, [
    { kind: 'incomplete', lang: 'nb', source: 'dock.json', translation: 'dock.nb.json', lacks: [], extra: [{ id: null, level: 3, text: 'Priser' }] },
    { kind: 'missing', lang: 'de', source: 'guide.json', translation: 'guide.de.json' },
    { kind: 'incomplete', lang: 'nb', source: 'guide.json', translation: 'guide.nb.json', lacks: [{ id: 'tides', level: 2, text: 'Tides' }], extra: [] },
  ]);
});

test('the table counts each language and lists each problem; --check exits 1 on any, 0 on none', async () => {
  const dir = folder(SUFFIXED);
  const r = await call(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^language {2}done {2}missing {2}incomplete {2}stale\nde {11}1 {8}1 {11}0 {6}0\nnb {11}0 {8}0 {11}2 {6}0\n/);
  assert.match(r.stdout, /missing {5}de {2}guide\.de\.json: no translation of guide\.json/);
  assert.match(r.stdout, /incomplete {2}nb {2}guide\.nb\.json lacks "Tides" \(level 2\)/);
  assert.equal((await call(dir, '--check')).status, 1);
  const clean = await call(folder({ 'dock.json': DOCK, 'dock.de.json': SUFFIXED['dock.de.json'] }), '--check');
  assert.equal(clean.status, 0, clean.stderr);
});

test('en/ beside nb/ and de/ is the folder layout, and a folder mirroring no source doc is no language', async () => {
  const dir = folder({ 'en/guide.json': GUIDE, 'en/dock.json': DOCK, 'nb/guide.json': GUIDE, 'de/dock.json': DOCK, 'api/notes.json': doc('Notes') });
  const out = JSON.parse((await call(dir, '--json')).stdout);
  assert.deepEqual(out.languages.map((l) => l.lang), ['de', 'nb']);
  assert.deepEqual(out.problems.map((pr) => [pr.kind, pr.translation]), [['missing', 'nb/dock.json'], ['missing', 'de/guide.json']]);
  const nb = JSON.parse((await call(folder({ 'nb/guide.json': GUIDE, 'no/guide.json': GUIDE }), '--source', 'nb', '--json')).stdout);
  assert.deepEqual(nb.languages, [{ lang: 'no', done: 1, missing: 0, incomplete: 0, stale: 0 }]);
});

test('translations.layout in portable-doc.json sets the layout, and a wrong one is refused', async () => {
  const files = { 'en/guide.json': GUIDE, 'nb/guide.json': GUIDE, 'en/guide.de.json': GUIDE };
  assert.deepEqual(JSON.parse((await call(folder(files), '--json')).stdout).languages.map((l) => l.lang), ['nb']);
  const suffix = JSON.parse((await call(folder({ ...files, 'portable-doc.json': { translations: { layout: 'suffix' } } }), '--json')).stdout);
  assert.deepEqual(suffix.languages, [{ lang: 'de', done: 1, missing: 1, incomplete: 0, stale: 0 }]);
  assert.deepEqual(suffix.problems, [{ kind: 'missing', lang: 'de', source: 'nb/guide.json', translation: 'nb/guide.de.json' }]);
  const wrong = await call(folder({ ...files, 'portable-doc.json': { translations: { layout: 'sideways' } } }));
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /"translations" must be/);
});

test('in git, a later change to the source\'s words makes its translation stale; a key-order change does not', async () => {
  const dir = folder({ 'dock.json': DOCK, 'dock.nb.json': doc('Dock', h(null, 2, 'Drivstoff'), p('Diesel klokka seks.')) });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'Docs');
  const stale = async () => JSON.parse((await call(dir, '--json')).stdout).problems.filter((pr) => pr.kind === 'stale');
  assert.deepEqual(await stale(), []);
  fs.writeFileSync(path.join(dir, 'dock.json'), JSON.stringify({ blocks: DOCK.blocks.map((b) => Object.fromEntries(Object.entries(b).reverse())), title: 'Dock' }, null, 2));
  git('commit', '-q', '-a', '-m', 'Reorder keys');
  assert.deepEqual(await stale(), []);
  fs.writeFileSync(path.join(dir, 'dock.json'), JSON.stringify(doc('Dock', h(null, 2, 'Fuel'), p('Diesel at seven.'))));
  git('commit', '-q', '-a', '-m', 'Later hours');
  const short = git('log', '-1', '--format=%h').trim();
  assert.deepEqual(await stale(), [{ kind: 'stale', lang: 'nb', source: 'dock.json', translation: 'dock.nb.json', commit: short }]);
  const r = await call(dir, '--check');
  assert.equal(r.status, 1);
  assert.match(r.stdout, new RegExp(`stale {7}nb {2}dock\\.nb\\.json: dock\\.json changed in ${short} after it`));
  fs.writeFileSync(path.join(dir, 'dock.nb.json'), JSON.stringify(doc('Dock', h(null, 2, 'Drivstoff'), p('Diesel klokka sju.'))));
  git('commit', '-q', '-a', '-m', 'Translate');
  assert.deepEqual(await stale(), []);
});

test('a file, a missing folder and a translation that is not a doc are exit 2 naming them', async () => {
  const dir = folder({ 'guide.json': GUIDE, 'guide.nb.json': '{ "blocks": [ }' });
  const bad = await call(dir);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /guide\.nb\.json/);
  const file = await call(path.join(dir, 'guide.json'));
  assert.equal(file.status, 2);
  assert.match(file.stderr, /is a file; give the folder/);
  const missing = await call(path.join(dir, 'nowhere'));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /nowhere/);
  assert.match((await call(dir, '--source', 'not a tag')).stderr, /--source takes a language tag/);
});
