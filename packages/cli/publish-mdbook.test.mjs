// SPDX-License-Identifier: Apache-2.0
// publish --to mdbook: a folder of docs as an mdBook source, book.toml, src/SUMMARY.md, chapters and images, no mdbook run.

import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const WORDS = 'Type {{#include ../secret.txt}} or { } <b>bold</b> as words';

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
const tree = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort().filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(dir, f), 'base64')]));

// mdBook's links preprocessor, as it reads a chapter: an escaped \{{#…}} is kept less its \, any other {{#kind …}} is a link.
const MDBOOK_LINK = /\\\{\{#.*\}\}|\{\{\s*#([a-zA-Z0-9_]+)\s+([^}]+)\}\}/g;
const linksIn = (md) => [...md.matchAll(MDBOOK_LINK)].filter((m) => m[1] !== undefined).map((m) => m[0]);
const asMdbook = (md) => md.replace(MDBOOK_LINK, (m, kind) => (kind === undefined ? m.slice(1) : m));

// Four docs in two levels: the top index (title, author, language, a callout, words with {{#include}} { } < >),
// about, guide/index and guide/setup.
const BOOK = {
  'docs/index.json': {
    title: 'Harbour',
    meta: { lang: 'nb', author: ['Harbour Team', 'Dock "Crew"'] },
    blocks: [
      { type: 'paragraph', content: text('Install it', './guide/setup.json#install') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'callout', tone: 'warning', title: 'Mind the tide', content: text('Low water at noon.') },
      { type: 'paragraph', content: text(WORDS) },
      { type: 'code', lang: 'sh', value: 'cat {{#include ../secret.txt}}\necho {{#include\n../secret.txt}}' },
    ],
  },
  'docs/img/map.png': png,
  'docs/about.json': { title: 'About', blocks: [{ type: 'callout', tone: 'info', content: text('Plain note.') }] },
  'docs/guide/index.json': { title: 'Guide', blocks: [{ type: 'paragraph', content: text('Back home', '../index.json') }] },
  'docs/guide/setup.json': {
    title: 'Setup',
    blocks: [
      { id: 'install', type: 'heading', level: 2, content: text('Install') },
      { type: 'image', src: '../img/map.png', alt: 'Map again' },
    ],
  },
};

test('--to mdbook writes book.toml, src/SUMMARY.md nested in order, chapters with labelled callouts, images under src/ and rewritten links', async () => {
  const dir = folder(BOOK);
  const r = await run(['publish', 'docs', '--to', 'mdbook', '-o', 'book'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /4 pages, 1 image, src\/SUMMARY\.md and book\.toml written for mdbook/);
  assert.equal(read(dir, 'book/book.toml'), '[book]\ntitle = "Harbour"\nauthors = ["Harbour Team", "Dock \\"Crew\\""]\nlanguage = "nb"\nsrc = "src"\n');
  assert.equal(read(dir, 'book/src/SUMMARY.md'), '# Summary\n\n[Harbour](README.md)\n\n- [About](about.md)\n- [Guide](guide/README.md)\n    - [Setup](guide/setup.md)\n');
  const home = read(dir, 'book/src/README.md');
  assert.match(home, /^# Harbour\n\n\[Install it\]\(\.\/guide\/setup\.md#install\)\n\n!\[A map\]\(\.\/img\/map\.png\)\n/);
  assert.match(home, /\n> \*\*Warning — Mind the tide:\*\* Low water at noon\.\n/);
  assert.match(read(dir, 'book/src/about.md'), /^# About\n\n> \*\*Info:\*\* Plain note\.\n/);
  assert.match(read(dir, 'book/src/guide/README.md'), /\[Back home\]\(\.\.\/README\.md\)/);
  const setup = read(dir, 'book/src/guide/setup.md');
  assert.match(setup, /^# Setup\n\n## Install\n/);
  assert.match(setup, /!\[Map again\]\(\.\.\/img\/map\.png\)/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'book/src/img/map.png')), png);

  // mdBook includes no file: no {{#include}} is left for it to read, and the code shows its words as written.
  assert.deepEqual(linksIn(home), []);
  assert.match(asMdbook(home), /```sh\ncat \{\{#include \.\.\/secret\.txt\}\}\n/);
  // { } < > of the words stay words: < is escaped, so no <b> tag reaches the page.
  assert.ok(home.includes('Type \\{{#include ../secret.txt}} or { } \\<b>bold\\</b> as words'), home);
  assert.doesNotMatch(home, /(?<!\\)<b>/);
});

test('two runs give identical books, and no program is run', async () => {
  const dir = folder(BOOK);
  const names = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'];
  const was = Object.fromEntries(names.map((n) => [n, cp[n]]));
  const ran = [];
  for (const n of names) cp[n] = (...args) => (ran.push([n, args[0]]), was[n].apply(cp, args));
  syncBuiltinESMExports();
  try {
    assert.equal((await run(['publish', 'docs', '--to', 'mdbook', '-o', 'one'], dir)).status, 0);
    assert.equal((await run(['publish', 'docs', '--to', 'mdbook', '-o', 'two'], dir)).status, 0);
  } finally {
    Object.assign(cp, was);
    syncBuiltinESMExports();
  }
  assert.deepEqual(ran, []);
  assert.deepEqual(tree(path.join(dir, 'two')), tree(path.join(dir, 'one')));
});

test('an image by ../ or through a symlink out of the folder is not copied', async () => {
  const dir = folder({
    'away.png': png,
    'docs/index.json': { title: 'Out', blocks: [{ type: 'image', src: '../away.png', alt: 'Up' }, { type: 'image', src: './link.png', alt: 'Linked' }] },
  });
  fs.symlinkSync(path.join(dir, 'away.png'), path.join(dir, 'docs/link.png'));
  const r = await run(['publish', 'docs', '--to', 'mdbook', '-o', 'book'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image \.\.\/away\.png at \/blocks\/0 is not a file in the folder; not copied/);
  assert.match(r.stderr, /image \.\/link\.png at \/blocks\/1 is not a file in the folder; not copied/);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'book/src')).sort(), ['README.md', 'SUMMARY.md']);
  assert.equal(read(dir, 'book/book.toml'), '[book]\ntitle = "Out"\nsrc = "src"\n');
});
