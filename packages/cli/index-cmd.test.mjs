// `portable-doc index` writes a folder's search index, and search-reader.js ranks a query on it as
// `portable-doc search` ranks the folder: same rows, order, anchors and snippets, with no Node import.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { readIndex } from './search-reader.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-index-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
const para = (value) => ({ type: 'paragraph', content: text(value) });
const docs = path.join(tmp, 'docs');
fs.mkdirSync(path.join(docs, 'guides'), { recursive: true });
const put = (name, blocks) => fs.writeFileSync(path.join(docs, name), JSON.stringify({ blocks }));
put('start.json', [para('Read this first.'), heading(1, 'Install'), para('Install the tool on Windows, macOS or Linux.'), heading(2, 'On Windows'), para('Run the installer for Windows and restart the shell.')]);
put('faq.json', [heading(1, 'FAQ'), heading(2, 'Windows paths'), para('Windows paths use backslashes; the tool reads both.'), heading(2, 'Upgrading'), para('Install the new release over the old one.')]);
put('guides/linux.json', [heading(1, 'Linux'), para('Install with the package manager.'), heading(2, 'Café notes'), para('No Windows here.')]);

async function run(...args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const indexOf = (file) => readIndex(JSON.parse(fs.readFileSync(file, 'utf8')));

test('the reader on the written index gives the rows search --json gives on the folder', async () => {
  const out = path.join(tmp, 'search.json');
  const wrote = await run('index', docs, '-o', out);
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.match(wrote.stderr, /search\.json: 8 sections from 3 docs/);
  const index = indexOf(out);
  for (const query of ['install windows', 'cafe', 'the restart', 'upgrading release']) {
    const searched = await run('search', query, docs, '--json');
    assert.equal(searched.status, 0, searched.stderr);
    const want = JSON.parse(searched.stdout);
    assert.deepEqual(index.search(query), want, query);
    assert.deepEqual(index.search(query, { limit: 3 }), want.slice(0, 3), query);
  }
  const top = index.search('install windows', { limit: 3 });
  assert.deepEqual(top.map((r) => r.anchor), ['install', 'on-windows', 'windows-paths']);
  assert.match(top[0].snippet, /\*\*Windows\*\*/);
  assert.deepEqual(index.search('zebra'), []);
});

test('--base-url gives each row its page address, --ext / folder-style ones', async () => {
  const out = path.join(tmp, 'pages.json');
  assert.equal((await run('index', docs, '-o', out, '--base-url', 'https://example.org/docs')).status, 0);
  const [first] = indexOf(out).search('windows installer');
  assert.equal(first.url, 'https://example.org/docs/start.html#on-windows');
  assert.equal((await run('index', docs, '-o', out, '--base-url', 'https://example.org/docs/', '--ext', '/')).status, 0);
  assert.equal(indexOf(out).search('package manager')[0].url, 'https://example.org/docs/guides/linux/#linux');
  assert.equal((await run('index', docs, '--ext', '/')).status, 2, '--ext without --base-url');
  assert.equal((await run('index', docs, '--base-url', 'ftp://example.org/')).status, 2);
});

test('an index written inside the folder is not read as a doc on the next run; a bad doc writes nothing', async () => {
  const out = path.join(docs, 'search.json');
  assert.equal((await run('index', docs, '-o', out)).status, 0);
  const again = await run('index', docs, '-o', out);
  assert.equal(again.status, 0, again.stderr);
  fs.rmSync(out);
  fs.writeFileSync(path.join(docs, 'broken.json'), '{ "blocks": [ }');
  const bad = await run('index', docs, '-o', path.join(tmp, 'never.json'));
  fs.rmSync(path.join(docs, 'broken.json'));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /broken\.json/);
  assert.equal(fs.existsSync(path.join(tmp, 'never.json')), false);
});

test('the reader refuses another format or version', () => {
  assert.throws(() => readIndex({ format: 'other', version: 1, docs: [], sections: [] }), /not a portable-doc-search index/);
  assert.throws(() => readIndex({ format: 'portable-doc-search', version: 2, docs: [], sections: [] }), /version 2/);
});

test('the reader imports no node: module, nor anything but files beside it that do the same', () => {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\bprocess\.|\bBuffer\b|\brequire\(|\bimport\(/, `${path.basename(file)} reaches for Node`);
    for (const [, spec] of source.matchAll(/^\s*(?:import|export)\b[^'"\n]*?\bfrom\s*['"]([^'"]+)['"]/gm)) {
      assert.match(spec, /^\.\.?\//, `${path.basename(file)} imports ${spec}`);
      visit(path.join(path.dirname(file), spec));
    }
  };
  visit(path.join(import.meta.dirname, 'search-reader.js'));
  assert.deepEqual([...seen].map((f) => path.basename(f)).sort(), ['search-reader.js', 'search-words.js']);
});
