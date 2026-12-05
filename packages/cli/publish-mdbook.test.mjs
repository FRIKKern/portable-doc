// SPDX-License-Identifier: Apache-2.0
// publish --to mdbook: a folder of docs as an mdBook source, book.toml, src/SUMMARY.md, chapters and images.

import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, mock, test } from 'node:test';
import { main } from './index.js';
import { mdbookSummary, mdbookText } from './publish-mdbook.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-mdbook-')));
  made.push(dir);
  for (const [name, body] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  return dir;
}

async function run(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const was = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  return r;
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const tree = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((rel) => [rel, fs.statSync(path.join(dir, rel)).isFile() ? fs.readFileSync(path.join(dir, rel)).toString('base64') : '/']);

// Four docs: the top index (title, lang, authors), About with hostile text, guide/index with its own h1, guide/setup with a link, image and callout.
const BOOK = {
  'src/index.json': { title: 'Harbour {guide}', meta: { lang: 'nb', author: ['Ada', 'Bo "B"'] }, blocks: [{ type: 'paragraph', content: text('Start with setup', './guide/setup.json#tides') }] },
  'src/about.json': { title: 'About <us>', blocks: [{ type: 'paragraph', content: text('a <script>x</script> { } {{#include ../../secret.txt}}') }, { type: 'code', language: 'text', value: 'x {{#include y}}' }] },
  'src/guide/index.json': { title: 'Guide', blocks: [{ type: 'heading', level: 1, content: text('The guide') }] },
  'src/guide/setup.json': {
    title: 'Setup',
    blocks: [
      { id: 'tides', type: 'heading', level: 2, content: text('Tides') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'callout', tone: 'warning', content: text('Mind the tide.') },
      { type: 'paragraph', content: text('Back', '../index.json') },
    ],
  },
  'src/guide/img/map.png': png,
};

test('--to mdbook writes book.toml, src/SUMMARY.md nested in order, chapters, the image; the same twice; runs no program', async () => {
  const dir = folder(BOOK);
  const ran = [];
  for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) mock.method(cp, name, (...args) => ran.push([name, args[0]]));
  syncBuiltinESMExports();
  let r;
  try {
    r = await run(['publish', 'src', '--to', 'mdbook', '-o', 'book'], dir);
    assert.equal((await run(['publish', 'src', '--to', 'mdbook', '-o', 'again'], dir)).status, 0);
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(ran, []);
  assert.match(r.stderr, /4 pages, 1 image, src\/SUMMARY\.md and book\.toml written for mdbook/);
  assert.equal(read(dir, 'book/book.toml'), '[book]\ntitle = "Harbour {guide}"\nauthors = ["Ada", "Bo \\"B\\""]\nlanguage = "nb"\nsrc = "src"\n');
  assert.equal(read(dir, 'book/src/SUMMARY.md'), '# Summary\n\n[Harbour \\{guide\\}](index.md)\n\n- [About \\<us\\>](about.md)\n- [Guide](guide/index.md)\n  - [Setup](guide/setup.md)\n');
  assert.equal(read(dir, 'book/src/index.md'), '# Harbour {guide}\n\n[Start with setup](./guide/setup.md#tides)\n');
  assert.equal(read(dir, 'book/src/guide/index.md'), '# The guide\n');
  assert.equal(read(dir, 'book/src/guide/setup.md'), '# Setup\n\n## Tides\n\n![A map](./img/map.png)\n\n> **Warning:** Mind the tide.\n\n[Back](../index.md)\n');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'book/src/guide/img/map.png')), png);
  // < > stay text, and no {{#include}} of the doc's words reaches mdBook's preprocessor, in prose or code.
  assert.equal(read(dir, 'book/src/about.md'), '# About \\<us>\n\na \\<script>x\\</script> { } \\{{#include ../../secret.txt}}\n\n```text\nx \\{{#include y}}\n```\n');
  // Deterministic: a second publish to another folder writes the same files, byte for byte.
  assert.deepEqual(tree(path.join(dir, 'again')), tree(path.join(dir, 'book')));
});

test('mdbookText escapes every mdBook link of doc text; mdbookSummary makes a folder with no index a draft chapter', () => {
  assert.equal(mdbookText('{{#title x}} {{{#include a}}} {{ #include b}} {{#include c\nd}} {{ name }}'), '\\{{#title x}} {\\{{#include a}}} {\\{ #include b}} {\\{#include c\nd}} {{ name }}');
  assert.equal(mdbookSummary([{ folder: 'notes', items: [{ id: 'notes/a b', title: 'A' }] }]), '# Summary\n\n- [notes]()\n  - [A](<notes/a b.md>)\n');
});

test('--to mdbook copies no image through ../ or a symlink out of the folder, and refuses a SUMMARY doc', async () => {
  const dir = folder({
    'secret.png': png,
    'src/index.json': { title: 'Home', blocks: [{ type: 'image', src: '../secret.png', alt: 'up' }, { type: 'image', src: './link.png', alt: 'link' }] },
  });
  fs.symlinkSync(path.join(dir, 'secret.png'), path.join(dir, 'src/link.png'));
  const r = await run(['publish', 'src', '--to', 'mdbook', '-o', 'book'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image "?\.\.\/secret\.png"? at .* is not a file in the folder; not copied/);
  assert.match(r.stderr, /image "?\.\/link\.png"? at .* is not a file in the folder; not copied/);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'book/src')).sort(), ['SUMMARY.md', 'index.md']);

  const clash = folder({ 'src/summary.json': { title: 'Summary', blocks: [] } });
  const c = await run(['publish', 'src', '--to', 'mdbook', '-o', 'book'], clash);
  assert.equal(c.status, 1);
  assert.match(c.stderr, /would be src\/SUMMARY\.md, the book's own; nothing written/);
  assert.equal(fs.existsSync(path.join(clash, 'book')), false);
});
