// SPDX-License-Identifier: Apache-2.0
// publish --to obsidian: a folder of docs as an Obsidian vault, <Title>.md notes, [[links]], attachments/ and .obsidian/app.json.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { toPlainText } from '@portable-doc/text';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { noteFiles, vaultNames } from './publish-obsidian.js';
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

// Linear time: one note's links read each linked doc's headings once, and the vault's names and pages once.
const marked = (value, href) => [{ type: 'text', value, marks: [{ type: 'link', href }, { type: 'strong' }] }];
const quiet = { stderr: () => {} };
const sited = (docs, wikiPages = []) => ({ notes: vaultNames(docs.map((d) => ({ id: d.id, title: d.doc.title }))), wikiPages, realFolder: null });

test('vaultNames numbers 12000 docs with one title in linear time, as counting from 2 does', () => {
  const docs = Array.from({ length: 12000 }, (_, i) => ({ id: `n/d${i}`, title: i % 2 ? 'Same' : 'SAME' }));
  const notes = underBudget(250, () => vaultNames(docs));
  assert.deepEqual(notes.get('n/d0'), { dir: 'n', name: 'SAME', file: 'n/SAME.md', link: 'SAME' });
  assert.deepEqual(notes.get('n/d1'), { dir: 'n', name: 'Same 2', file: 'n/Same 2.md', link: 'Same 2' });
  assert.deepEqual(notes.get('n/d11999'), { dir: 'n', name: 'Same 12000', file: 'n/Same 12000.md', link: 'Same 12000' });
  assert.equal(new Set([...notes.values()].map((n) => n.name.toLowerCase())).size, 12000);
  // A name a later number would take, taken first, is passed over: the next free number, as before.
  const mixed = vaultNames(['Tide 3', 'Tide', 'tide', 'Tide', 'TIDE 2', 'Tide'].map((title, i) => ({ id: `d${i}`, title })));
  assert.deepEqual([...mixed.values()].map((n) => n.name), ['Tide 3', 'Tide', 'tide 2', 'Tide 4', 'TIDE 2 2', 'Tide 5']);
});

test('3000 [[#heading]] links to one note\'s 3000 headings are written in linear time', () => {
  const blocks = Array.from({ length: 3000 }, (_, i) => ({ type: 'heading', level: 2, content: text(`Step ${i}`) }));
  blocks.push({ type: 'paragraph', content: Array.from({ length: 3000 }, (_, i) => ({ type: 'wikilink', target: `#step-${i}` })) });
  const d = { id: 'a', file: '/v/a.json', name: 'a.json', doc: { title: 'Steps', blocks } };
  const [[file, { data }], ...rest] = underBudget(250, () => noteFiles(sited([d]), d, new Map([[d.file, d]]), quiet));
  assert.equal(file, 'Steps.md');
  assert.deepEqual(rest, []);
  const heads = Array.from({ length: 3000 }, (_, i) => `## Step ${i}\n\n`).join('');
  assert.equal(data, `---\ntitle: Steps\n---\n${heads}${Array.from({ length: 3000 }, (_, i) => `[[#Step ${i}]]`).join('')}\n`);
});

test('marked links to 3000 notes in a 2.6 MB note are pointed at their .md in one pass over it', () => {
  const to = Array.from({ length: 3000 }, (_, i) => ({ id: `t/n${i}`, file: `/v/t/n${i}.json`, name: `n${i}.json`, doc: { title: `Note ${i}`, blocks: [] } }));
  const d = { id: 'a', file: '/v/a.json', name: 'a.json', doc: { title: 'Hub', blocks: [...to.map((t, i) => ({ type: 'paragraph', content: marked(`w${i}`, `./t/n${i}.json`) })), { type: 'code', language: 'text', code: 'tide table\n'.repeat(240000) }] } };
  const all = [d, ...to];
  const site = sited(all);
  const [[file, { data }]] = underBudget(250, () => noteFiles(site, d, new Map(all.map((x) => [x.file, x])), quiet));
  assert.equal(file, 'Hub.md');
  assert.equal(data, `---\ntitle: Hub\n---\n${to.map((t, i) => `[**w${i}**](./t/Note%20${i}.md)\n\n`).join('')}\`\`\`text\n${'tide table\n'.repeat(240000)}\`\`\`\n`);
});

test('6000 [[links]] among 16000 pages find their notes in linear time, file name first, then title', () => {
  const to = Array.from({ length: 6000 }, (_, i) => ({ id: `p${i}`, file: `/v/p${i}.json`, name: `p${i}.json`, doc: { title: `Page ${i}`, blocks: [] } }));
  const pages = Array.from({ length: 16000 }, (_, i) => ({ file: `/v/p${i}.json`, base: `p${i}`, keys: new Set([`page ${i}`, `p${i}`]) }));
  // A page named by one page's title and another's file name goes to the file name's.
  pages.push({ file: '/v/p1.json', base: 'page 0', keys: new Set() });
  const d = { id: 'w', file: '/v/w.json', name: 'w.json', doc: { title: 'Web', blocks: [{ type: 'paragraph', content: to.map((t, i) => ({ type: 'wikilink', target: `Page ${i}` })) }] } };
  const all = [d, ...to];
  const site = sited(all, pages);
  const [[, { data }]] = underBudget(250, () => noteFiles(site, d, new Map(all.map((x) => [x.file, x])), quiet));
  assert.equal(data, `---\ntitle: Web\n---\n[[Page 1]]${to.slice(1).map((t, i) => `[[Page ${i + 1}]]`).join('')}\n`);
});

test('a heading or page list changed between two notes is read as it is now', () => {
  const blocks = [
    { type: 'heading', level: 2, id: 'x', content: text('Old') },
    { type: 'paragraph', content: [{ type: 'wikilink', target: '#x' }, { type: 'wikilink', target: 'Shore' }] },
  ];
  const d = { id: 'a', file: '/v/a.json', name: 'a.json', doc: { title: 'A', blocks } };
  const b = { id: 'b', file: '/v/b.json', name: 'b.json', doc: { title: 'B', blocks: [] } };
  const pages = [{ file: '/v/a.json', base: 'a', keys: new Set(['a']) }];
  const site = sited([d, b], pages);
  const byFile = new Map([d, b].map((x) => [x.file, x]));
  assert.deepEqual(noteFiles(site, d, byFile, quiet), [['A.md', { data: '---\ntitle: A\n---\n## Old\n\n[[#Old]][[Shore]]\n' }]]);
  blocks[0].content = text('New');
  pages.push({ file: '/v/b.json', base: 'shore', keys: new Set(['shore']) });
  assert.deepEqual(noteFiles(site, d, byFile, quiet), [['A.md', { data: '---\ntitle: A\n---\n## New\n\n[[#New]][[B]]\n' }]]);
});

test('8000 links to one note from an 80000-character folder path are resolved in linear time', () => {
  const dir = `/v/${'harbour/'.repeat(10000)}`;
  const b = { id: 'b', file: `${dir}b.json`, name: 'b.json', doc: { title: 'B', blocks: [] } };
  const d = { id: 'a', file: `${dir}a.json`, name: 'a.json', doc: { title: 'A', blocks: Array.from({ length: 8000 }, () => ({ type: 'paragraph', content: marked('go', './b.json') })) } };
  const site = sited([d, b]);
  const [[file, { data }]] = underBudget(250, () => noteFiles(site, d, new Map([d, b].map((x) => [x.file, x])), quiet));
  assert.equal(file, 'A.md');
  assert.equal(data, `---\ntitle: A\n---\n${Array(8000).fill('[**go**](./B.md)').join('\n\n')}\n`);
});
