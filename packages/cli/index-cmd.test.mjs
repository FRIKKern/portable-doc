import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { INDEX_FORMAT, readIndex } from './search-reader.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'index-cmd-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const dir = path.join(tmp, 'docs');
fs.mkdirSync(path.join(dir, 'guide'), { recursive: true });
const h = (level, text) => ({ type: 'heading', level, text });
const p = (text) => ({ type: 'paragraph', text });
fs.writeFileSync(path.join(dir, 'start.json'), JSON.stringify({ blocks: [p('A short tour.'), h(2, 'Install on Windows'), p('Run the Windows installer, then open a new terminal.'), h(2, 'Install on a Mac'), p('Run brew install portable-doc.')] }));
fs.writeFileSync(path.join(dir, 'faq.json'), JSON.stringify({ blocks: [h(2, 'Upgrading'), p('Install it again to upgrade, on Windows too.'), h(2, 'Kafé'), p('The harbour café opens at six.')] }));
fs.writeFileSync(path.join(dir, 'guide', 'windows.json'), JSON.stringify([h(1, 'Windows notes'), p('Paths on Windows use backslashes; install them with care.')]));

test('index writes a versioned search.json of the folder, and the reader ranks "install windows" as search --json does', async () => {
  const out = path.join(tmp, 'search.json');
  const r = await call(['index', dir, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /: 6 sections of 3 docs\n$/);
  const file = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(file.format, INDEX_FORMAT);
  assert.deepEqual(file.docs.map((d) => d.path).sort(), ['faq.json', 'guide/windows.json', 'start.json']);
  const found = await call(['search', '--json', 'install windows', dir]);
  assert.equal(found.status, 0, found.stderr);
  const want = JSON.parse(found.stdout).map((row) => ({ ...row, file: path.relative(dir, row.file).split(path.sep).join('/') }));
  const got = readIndex(file).search('install windows');
  assert.ok(want.length >= 3, found.stdout);
  assert.deepEqual(got.slice(0, 3), want.slice(0, 3));
  assert.deepEqual(got, want);
  assert.deepEqual(got.slice(0, 3).map((row) => [row.file, row.anchor]), [['start.json', 'install-on-windows'], ['guide/windows.json', 'windows-notes'], ['faq.json', 'upgrading']]);
  assert.equal(got[0].snippet, 'Run the **Windows** installer, then open a new terminal.');
  assert.deepEqual(readIndex(file).search('cafe', { limit: 1 }).map((row) => row.anchor), ['kafé']);
});

test('--base-url gives each doc a page address and each row its url at the anchor; --ext / makes folder-style ones', async () => {
  const r = await call(['index', dir, '--base-url', 'https://example.org/docs']);
  assert.equal(r.status, 0, r.stderr);
  const index = readIndex(JSON.parse(r.stdout));
  assert.deepEqual(Object.fromEntries(index.docs.map((d) => [d.path, d.url])), {
    'faq.json': 'https://example.org/docs/faq.html',
    'guide/windows.json': 'https://example.org/docs/guide/windows.html',
    'start.json': 'https://example.org/docs/start.html',
  });
  assert.equal(index.search('install windows')[0].url, 'https://example.org/docs/start.html#install-on-windows');
  const folders = readIndex(JSON.parse((await call(['index', dir, '--base-url', 'https://example.org/', '--ext', '/'])).stdout));
  assert.equal(folders.search('backslashes')[0].url, 'https://example.org/guide/windows/#windows-notes');
  assert.equal((await call(['index', dir, '--base-url', 'ftp://example.org/'])).status, 2);
});

test('index stops on a file that is not a doc and on stdin, writing nothing', async () => {
  const bad = path.join(tmp, 'bad');
  fs.mkdirSync(bad);
  fs.writeFileSync(path.join(bad, 'broken.json'), '{ nope');
  const out = path.join(tmp, 'none.json');
  const r = await call(['index', bad, '-o', out]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /broken\.json/);
  assert.equal(fs.existsSync(out), false);
  assert.equal((await call(['index', '-'])).status, 2);
});

test('the reader imports no node: module, nor anything else, so a browser loads it as it is', () => {
  const source = fs.readFileSync(new URL('./search-reader.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\b|\bimport\s*\(|\brequire\s*\(|['"]node:/m);
  assert.throws(() => readIndex({ format: 'other', version: 1 }), /not a portable-doc-search-index version 1 file/);
});
