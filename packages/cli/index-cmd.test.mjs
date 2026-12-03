import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { searchFile } from './search-reader.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'index-cmd-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const docs = path.join(dir, 'docs');
const h = (text) => ({ type: 'heading', level: 2, text });
const p = (text) => ({ type: 'paragraph', text });
const DOCS = {
  'start.json': [p('A short tour of the tools.'), h('Install'), p('Run npm install portable-doc to add the CLI on Linux, a Mac or Windows.'), h('Write a doc'), p('Open the editor and start typing.')],
  'guides/windows.json': [h('Windows'), p('On Windows, install Node first, then the CLI.'), { type: 'section', blocks: [p('PowerShell and cmd both work.')] }, h('Paths'), p('Windows paths use backslashes; the CLI takes both.')],
  'faq.md': '## Upgrading\n\nWhen a newer release is out, install it again.\n\n## Kafé\n\nThe harbour café opens at six.\n',
};
for (const [name, value] of Object.entries(DOCS)) {
  fs.mkdirSync(path.dirname(path.join(docs, name)), { recursive: true });
  fs.writeFileSync(path.join(docs, name), typeof value === 'string' ? value : JSON.stringify({ blocks: value }));
}

test('index of a folder of three docs writes search.json, and the reader on it gives what search --json gives on the folder', async () => {
  const out = path.join(dir, 'search.json');
  const wrote = await call(['index', docs, '-o', out]);
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.match(wrote.stderr, /search\.json: 3 docs, \d+ sections\n$/);
  const index = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(index.format, 'portable-doc-search');
  assert.equal(index.version, 1);
  for (const query of ['install windows', 'cafe', 'paths backslashes cli']) {
    const searched = await call(['search', query, docs, '--json']);
    assert.equal(searched.status, 0, searched.stderr);
    const want = JSON.parse(searched.stdout);
    const got = searchFile(index, query).map(({ url, ...row }) => row);
    assert.deepEqual(got, want, `query "${query}"`);
  }
  const top = searchFile(index, 'install windows', { limit: 3 });
  assert.equal(top.length, 3);
  assert.deepEqual(top.map((r) => r.anchor), JSON.parse((await call(['search', 'install windows', docs, '--json', '--limit', '3'])).stdout).map((r) => r.anchor));
  assert.match(top[0].snippet, /\*\*Windows\*\*/);
  assert.deepEqual(searchFile(index, 'zebra'), []);
  // The index written last time, inside the folder, is not read as a doc the next time.
  const inside = await call(['index', docs, '-o', path.join(docs, 'search.json')]);
  assert.equal(inside.status, 0, inside.stderr);
  assert.equal((await call(['index', docs, '-o', path.join(docs, 'search.json')])).status, 0);
  fs.rmSync(path.join(docs, 'search.json'));
});

test('--base-url sets each doc a page address under it, .json and .md replaced by --ext', async () => {
  const urls = async (...more) => {
    const r = await call(['index', docs, '--base-url', 'https://example.org/docs', ...more]);
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(JSON.parse(r.stdout).docs.map((d) => [path.relative(docs, d.file).split(path.sep).join('/'), d.url]));
  };
  assert.deepEqual(await urls(), { 'faq.md': 'https://example.org/docs/faq.html', 'guides/windows.json': 'https://example.org/docs/guides/windows.html', 'start.json': 'https://example.org/docs/start.html' });
  assert.equal((await urls('--ext', '/'))['guides/windows.json'], 'https://example.org/docs/guides/windows/');
  const index = JSON.parse((await call(['index', docs, '--base-url', 'https://example.org/'])).stdout);
  assert.equal(searchFile(index, 'backslashes')[0].url, 'https://example.org/guides/windows.html');
  assert.equal(searchFile(JSON.parse((await call(['index', docs])).stdout), 'backslashes')[0].url, null, 'no --base-url, no address');
  assert.equal((await call(['index', docs, '--base-url', 'ftp://example.org/'])).status, 2);
  assert.equal((await call(['index', docs, '--ext', 'html'])).status, 2);
});

test('the reader imports nothing, so a browser loads it as one file, and refuses a file that is not an index', () => {
  const source = fs.readFileSync(new URL('./search-reader.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\b|\bimport\s*\(|\brequire\s*\(|node:/m);
  assert.throws(() => searchFile({ blocks: [] }, 'install'), /not a portable-doc-search index, version 1/);
  assert.throws(() => searchFile({ format: 'portable-doc-search', version: 2, docs: [], sections: [], words: {} }, 'install'), /version 1/);
});
