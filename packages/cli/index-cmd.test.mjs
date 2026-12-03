import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { readIndex } from './search-reader.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'index-cmd-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const docs = path.join(dir, 'docs');
const heading = (level, text) => ({ type: 'heading', level, text });
const para = (text) => ({ type: 'paragraph', text });
const DOCS = {
  'start.json': [para('A short tour of the tools.'), heading(2, 'Install'), para('Run npm install portable-doc to add the CLI.'), heading(3, 'On Windows'), para('Open PowerShell as an administrator, then install with npm.')],
  'guides/windows.json': [heading(1, 'Windows notes'), para('Paths on Windows use a backslash; the CLI reads both.'), heading(2, 'Install offline'), para('Copy the package to the Windows machine and install it from the file.')],
  'faq.json': [heading(2, 'Upgrading'), para('When a newer release is out, install it again.'), heading(2, 'Kafé'), para('The harbour café opens at six.')],
};
for (const [name, blocks] of Object.entries(DOCS)) {
  fs.mkdirSync(path.dirname(path.join(docs, name)), { recursive: true });
  fs.writeFileSync(path.join(docs, name), JSON.stringify({ blocks }));
}
const out = path.join(dir, 'search.json');

test('index writes search.json, and the reader on it gives search --json\'s first three rows for "install windows"', async () => {
  const r = await call(['index', docs, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /search\.json: 7 sections from 3 docs\n$/);
  const index = readIndex(fs.readFileSync(out, 'utf8'));
  assert.deepEqual([index.docs, index.sections], [3, 7]);
  const searched = await call(['search', '--json', '--limit', '3', 'install windows', docs]);
  assert.equal(searched.status, 0, searched.stderr);
  const want = JSON.parse(searched.stdout);
  assert.equal(want.length, 3);
  const got = index.search('install windows', { limit: 3 });
  assert.deepEqual(got.map((row) => ({ ...row, file: path.join(docs, row.file) })), want);
  assert.deepEqual(got.map((row) => `${row.file}#${row.anchor}`).slice(0, 2), ['start.json#on-windows', 'guides/windows.json#install-offline']);
  assert.ok(got.every((row) => row.snippet.includes('**')), JSON.stringify(got));
  assert.deepEqual(index.search('the og'), []);
});

test('--base-url gives each doc its page address, .json replaced by --ext', async () => {
  const html = JSON.parse((await call(['index', docs, '--base-url', 'https://example.org/docs'])).stdout);
  assert.deepEqual(html.docs.map((d) => d.url), ['https://example.org/docs/faq.html', 'https://example.org/docs/guides/windows.html', 'https://example.org/docs/start.html']);
  const r = await call(['index', docs, '--base-url', 'https://example.org/docs/', '--ext', '/']);
  assert.equal(r.status, 0, r.stderr);
  const [top] = readIndex(r.stdout).search('install windows');
  assert.deepEqual([top.file, top.url, top.anchor], ['start.json', 'https://example.org/docs/start/', 'on-windows']);
  for (const args of [['--base-url', 'ftp://example.org/'], ['--ext', '.html'], ['--base-url', 'https://example.org/', '--ext', 'html'], ['-']]) {
    assert.equal((await call(['index', ...(args[0] === '-' ? [] : [docs]), ...args])).status, 2, args.join(' '));
  }
});

test('an -o file inside the folder is not read as a doc on the next run; a broken doc writes nothing', async () => {
  const inside = path.join(docs, 'search.json');
  for (let run = 0; run < 2; run++) assert.equal((await call(['index', docs, '-o', inside])).status, 0);
  assert.equal(readIndex(fs.readFileSync(inside, 'utf8')).docs, 3);
  fs.rmSync(inside);
  const broken = path.join(dir, 'broken');
  fs.mkdirSync(broken);
  fs.writeFileSync(path.join(broken, 'bad.json'), '{ "blocks": [ }');
  const r = await call(['index', broken, '-o', path.join(dir, 'none.json')]);
  assert.equal(r.status, 2);
  assert.ok(!fs.existsSync(path.join(dir, 'none.json')));
});

test('the reader refuses another format or version', () => {
  assert.throws(() => readIndex({ format: 'other', docs: [], sections: [] }), /not a portable-doc-search index/);
  assert.throws(() => readIndex({ format: 'portable-doc-search', version: 2, docs: [], sections: [] }), /version 2/);
});

test('the reader imports no node: module, and nothing beyond its own relative files', () => {
  const seen = new Set();
  const walk = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const source = fs.readFileSync(url, 'utf8');
    for (const [, from, bare] of source.matchAll(/^\s*(?:import|export)\s[^;'"]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
      const spec = from ?? bare;
      assert.ok(spec.startsWith('./'), `${path.basename(url.pathname)} imports ${spec}`);
      walk(new URL(spec, url));
    }
    assert.doesNotMatch(source, /\bimport\s*\(|\brequire\s*\(|['"]node:/, `${path.basename(url.pathname)} loads a module another way`);
  };
  walk(new URL('./search-reader.js', import.meta.url));
  assert.deepEqual([...seen].map((href) => path.basename(new URL(href).pathname)), ['search-reader.js', 'search-rank.js']);
});
