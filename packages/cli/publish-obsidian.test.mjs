// SPDX-License-Identifier: Apache-2.0
// publish --to obsidian: a folder of docs as an Obsidian vault, notes by title, [[wikilinks]], attachments/ and .obsidian/app.json.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { noteName, noteNames, obsidianLinks } from './publish-obsidian.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-obsidian-')));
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
// Every file under `dir` with its bytes, by its path from there.
const tree = (dir) => fs.readdirSync(dir, { recursive: true }).sort().filter((rel) => fs.statSync(path.join(dir, rel)).isFile()).map((rel) => [rel, fs.readFileSync(path.join(dir, rel)).toString('base64')]);
// A doc's words, every text value of its blocks in order; and the targets of its [[wikilinks]].
const words = (v) => (Array.isArray(v) ? v.flatMap(words) : v && typeof v === 'object' ? (v.type === 'text' && typeof v.value === 'string' ? [v.value] : Object.values(v).flatMap(words)) : []);
const wikilinks = (v) => (Array.isArray(v) ? v.flatMap(wikilinks) : v && typeof v === 'object' ? [...(v.type === 'wikilink' ? [v.target] : []), ...Object.values(v).flatMap(wikilinks)] : []);

// Three docs in guide/: the index (tags and an alias) links Setup, Setup links a heading of Tides, shows an image and a callout, Tides links the index back.
const GUIDE = {
  'src/guide/index.json': { title: 'Guide', meta: { tags: ['harbour'], aliases: ['Start here'] }, blocks: [{ type: 'paragraph', content: text('Setup', './setup.json') }] },
  'src/guide/setup.json': {
    title: 'Setup',
    blocks: [
      { type: 'paragraph', content: text('High tides', './tides.json#high-water') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'callout', tone: 'info', content: text('Check the chart.') },
    ],
  },
  'src/guide/img/map.png': png,
  'src/guide/tides.json': {
    title: 'High tides',
    blocks: [
      { id: 'high-water', type: 'heading', level: 2, content: text('High water') },
      { type: 'paragraph', content: text('Guide', './index.json') },
    ],
  },
};

test('--to obsidian writes notes by title with [[wikilinks]], the image under attachments/ and .obsidian/app.json', async () => {
  const dir = folder(GUIDE);
  const r = await run(['publish', 'src', '--to', 'obsidian', '-o', 'vault'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and \.obsidian\/app\.json written for obsidian/);
  const guide = read(dir, 'vault/guide/Guide.md');
  assert.match(guide, /^---\ntitle: Guide\n[^]*tags:[^]*harbour[^]*aliases:[^]*Start here[^]*\n---\n/);
  assert.match(guide, /\n\[\[Setup\]\]\n$/);
  const setup = read(dir, 'vault/guide/Setup.md');
  assert.match(setup, /\[\[High tides#High water\|High tides\]\]/);
  assert.match(setup, /!\[\[attachments\/guide\/img\/map\.png\|A map\]\]/);
  assert.match(setup, /> \[!note\] Check the chart\./);
  assert.match(read(dir, 'vault/guide/High tides.md'), /\n\[\[Guide\]\]\n$/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'vault/attachments/guide/img/map.png')), png);
  assert.deepEqual(JSON.parse(read(dir, 'vault/.obsidian/app.json')), { useMarkdownLinks: false, newLinkFormat: 'shortest', attachmentFolderPath: 'attachments' });

  // Importing the vault back keeps each doc's words, and each link is a [[wikilink]] to a note and heading there.
  const back = await run(['import', 'vault', '-o', 'back'], dir);
  assert.equal(back.status, 0, back.stderr);
  for (const [note, src, links] of [
    ['guide/Guide', 'src/guide/index.json', ['Setup']],
    ['guide/Setup', 'src/guide/setup.json', ['High tides#High water']],
    ['guide/High tides', 'src/guide/tides.json', ['Guide']],
  ]) {
    const doc = JSON.parse(read(dir, `back/${note}.json`));
    assert.equal(doc.title, GUIDE[src].title, note);
    assert.deepEqual(words(doc.blocks), words(GUIDE[src].blocks), note);
    assert.deepEqual(wikilinks(doc.blocks), links, note);
    for (const link of links) {
      const [name, heading] = link.split('#');
      const md = read(dir, `vault/guide/${name}.md`);
      if (heading) assert.match(md, new RegExp(`^#+ ${heading}$`, 'm'), link);
    }
  }
  const image = JSON.parse(read(dir, 'back/guide/Setup.json')).blocks[1];
  assert.equal(image.type, 'image');
  assert.equal(image.src, 'attachments/guide/img/map.png');
});

test('two docs with one title get distinct wikilinks, and two runs write the same bytes', async () => {
  const docs = {
    'src/index.json': { title: 'Home', blocks: [{ type: 'paragraph', content: [...text('Notes', './a/notes.json'), ...text(' and '), ...text('Notes', './b/notes.json')] }] },
    'src/a/notes.json': { title: 'Notes', blocks: [{ type: 'paragraph', content: text('From a.') }] },
    'src/b/notes.json': { title: 'Notes', blocks: [{ type: 'paragraph', content: text('From b.') }] },
  };
  const dir = folder(docs);
  const r = await run(['publish', 'src', '--to', 'obsidian', '-o', 'one'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(dir, 'one/Home.md'), /\[\[a\/Notes\|Notes\]\] and \[\[b\/Notes\|Notes\]\]/);
  assert.match(read(dir, 'one/a/Notes.md'), /From a\./);
  assert.match(read(dir, 'one/b/Notes.md'), /From b\./);
  assert.equal((await run(['publish', 'src', '--to', 'obsidian', '-o', 'two'], dir)).status, 0);
  assert.deepEqual(tree(path.join(dir, 'two')), tree(path.join(dir, 'one')));
  const again = await run(['publish', 'src', '--to', 'obsidian', '-o', 'one'], dir);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(tree(path.join(dir, 'two')), tree(path.join(dir, 'one')));
});

test('note names: unsafe characters dropped, -2 on a clash in one folder, a folder prefix only when names repeat', () => {
  assert.equal(noteName('What? A [draft]: #1 / 2'), 'What A draft 1 2');
  const names = noteNames([
    { id: 'a', title: 'Setup' },
    { id: 'b', title: 'setup' },
    { id: 'x/c', title: 'Tides' },
    { id: 'y/d', title: 'Tides' },
    { id: 'z', title: '???' },
  ]);
  assert.deepEqual(Object.fromEntries(names), {
    a: { file: 'Setup.md', link: 'Setup' },
    b: { file: 'setup-2.md', link: 'setup-2' },
    'x/c': { file: 'x/Tides.md', link: 'x/Tides' },
    'y/d': { file: 'y/Tides.md', link: 'y/Tides' },
    z: { file: 'z.md', link: 'z' },
  });
  const t = [{ link: 'Setup', file: 'Setup.md', sub: '#Install it' }];
  assert.equal(obsidianLinks('[Setup#Install it](https://s.invalid/0)', 'https://s.invalid/', t), '[[Setup#Install it]]');
  assert.equal(obsidianLinks('[**Bold**](https://s.invalid/0)', 'https://s.invalid/', t), '[**Bold**](Setup.md#Install%20it)');
  assert.equal(obsidianLinks('| [Here](https://s.invalid/0) |', 'https://s.invalid/', t), '| [Here](Setup.md#Install%20it) |');
});
