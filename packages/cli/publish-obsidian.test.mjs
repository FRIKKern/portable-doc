// SPDX-License-Identifier: Apache-2.0
// publish --to obsidian: a folder of docs as an Obsidian vault, <Title>.md notes, [[links]], attachments/ and .obsidian/app.json.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { toPlainText } from '@portable-doc/text';
import { main } from './index.js';
import { wikilinks } from './wikilinks.js';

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
// Every file under `dir`, by its path from there, as bytes.
const tree = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter((rel) => fs.statSync(path.join(dir, rel)).isFile()).sort().map((rel) => [rel, fs.readFileSync(path.join(dir, rel))]));

// Three docs: the guide (tags, aliases, a callout) links a heading of High tides; Setup's title has a colon and shows a map; High tides links Setup by [[setup]].
const HARBOUR = {
  'src/index.json': {
    title: 'Harbour guide',
    meta: { tags: ['harbour', 'boats'], aliases: ['Start here'] },
    blocks: [
      { type: 'callout', tone: 'success', title: 'Before you sail', content: text('Check the tide table.') },
      { type: 'paragraph', content: [...text('Read the '), ...text('tide times', './harbour/tides.json#high-water'), ...text(' first.')] },
    ],
  },
  'src/guide/setup.json': { title: 'Setup: first steps', blocks: [{ type: 'paragraph', content: text('High tides', '../harbour/tides.json') }, { type: 'image', src: './img/map.png', alt: 'A map' }] },
  'src/guide/img/map.png': png,
  'src/harbour/tides.json': {
    title: 'High tides',
    blocks: [
      { id: 'high-water', type: 'heading', level: 2, content: text('High water') },
      { type: 'paragraph', content: [...text('Back to '), { type: 'wikilink', target: 'setup', children: text('Setup') }] },
    ],
  },
};

test('--to obsidian writes <Title>.md notes with [[Title#Heading]] links, the image in attachments/ and .obsidian/app.json', async () => {
  const dir = folder(HARBOUR);
  const r = await run(['publish', 'src', '--to', 'obsidian', '-o', 'vault'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and \.obsidian\/app\.json written for obsidian/);
  const guide = read(dir, 'vault/Harbour guide.md');
  assert.match(guide, /^---\ntitle: Harbour guide\n/);
  assert.match(guide, /tags:[\s\S]*harbour[\s\S]*boats/);
  assert.match(guide, /aliases:[\s\S]*Start here/);
  assert.match(guide, /^> \[!tip\] Before you sail\n> Check the tide table\.$/m);
  assert.match(guide, /Read the \[\[High tides#High water\|tide times\]\] first\./);
  assert.equal(read(dir, 'vault/guide/Setup first steps.md'), "---\ntitle: 'Setup: first steps'\n---\n[[High tides]]\n\n![[attachments/guide/img/map.png|A map]]\n");
  assert.match(read(dir, 'vault/harbour/High tides.md'), /## High water\n\nBack to \[\[Setup first steps\|Setup\]\]\n$/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'vault/attachments/guide/img/map.png')), png);
  assert.deepEqual(JSON.parse(read(dir, 'vault/.obsidian/app.json')), { useMarkdownLinks: false, newLinkFormat: 'shortest', attachmentFolderPath: 'attachments' });
});

test('importing the vault back keeps every doc\'s words and links', async () => {
  const dir = folder(HARBOUR);
  assert.equal((await run(['publish', 'src', '--to', 'obsidian', '-o', 'vault'], dir)).status, 0);
  const r = await run(['import', 'vault', '-o', 'back'], dir);
  assert.equal(r.status, 0, r.stderr);
  const back = (rel) => JSON.parse(read(dir, `back/${rel}`));
  const words = (doc) => toPlainText(doc).replace(/\s+/g, ' ').trim();
  // Each string a doc's blocks hold (text, a callout's title), as the words to find again.
  const strings = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? [v.value, v.title].filter((x) => typeof x === 'string').concat(strings(v.content ?? v.children ?? [])) : []);
  for (const [rel, from] of [['Harbour guide.json', 'src/index.json'], ['guide/Setup first steps.json', 'src/guide/setup.json'], ['harbour/High tides.json', 'src/harbour/tides.json']]) {
    const doc = back(rel);
    assert.equal(doc.title, JSON.parse(read(dir, from)).title);
    for (const s of strings(JSON.parse(read(dir, from)).blocks)) assert.ok(words(doc).includes(s.trim()), `${rel}: ${s}`);
  }
  assert.deepEqual(back('Harbour guide.json').meta.tags, ['harbour', 'boats']);
  const targets = (rel) => wikilinks(back(rel).blocks).map((w) => [w.target, w.text]);
  assert.deepEqual(targets('Harbour guide.json'), [['High tides#High water', 'tide times']]);
  assert.deepEqual(targets('guide/Setup first steps.json'), [['High tides', 'High tides']]);
  assert.deepEqual(targets('harbour/High tides.json'), [['Setup first steps', 'Setup']]);
  assert.equal(back('guide/Setup first steps.json').blocks.find((b) => b.type === 'image').src, 'attachments/guide/img/map.png');
});

test('two docs with one title get distinct notes and the folder in their [[links]]; a linked file goes to attachments/', async () => {
  const dir = folder({
    'src/index.json': { title: 'Home', blocks: [{ type: 'paragraph', content: [...text('Boats', './a/notes.json'), ...text(' and '), ...text('cars', './b/notes.json'), ...text(' and '), ...text('the list', './files/list.pdf')] }] },
    'src/a/notes.json': { title: 'Notes', blocks: [{ type: 'paragraph', content: text('Boats float.') }] },
    'src/b/notes.json': { title: 'Notes', blocks: [{ type: 'paragraph', content: text('Cars roll.') }] },
    'src/files/list.pdf': Buffer.from('%PDF-1.4\n'),
  });
  const r = await run(['publish', 'src', '--to', 'obsidian', '-o', 'vault'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(dir, 'vault/Home.md'), /\[\[a\/Notes\|Boats\]\] and \[\[b\/Notes\|cars\]\] and \[the list\]\(\.\/attachments\/files\/list\.pdf\)/);
  assert.ok(fs.existsSync(path.join(dir, 'vault/a/Notes.md')) && fs.existsSync(path.join(dir, 'vault/b/Notes.md')));
  assert.equal(read(dir, 'vault/attachments/files/list.pdf'), '%PDF-1.4\n');
});

test('two runs give identical vaults, and a second run into the same vault writes nothing new', async () => {
  const dir = folder(HARBOUR);
  assert.equal((await run(['publish', 'src', '--to', 'obsidian', '-o', 'one'], dir)).status, 0);
  assert.equal((await run(['publish', 'src', '--to', 'obsidian', '-o', 'two'], dir)).status, 0);
  assert.deepEqual(tree(path.join(dir, 'two')), tree(path.join(dir, 'one')));
  const again = await run(['publish', 'src', '--to', 'obsidian', '-o', 'one'], dir);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stderr, /3 pages and 1 image written for obsidian/);
});
