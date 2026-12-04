// SPDX-License-Identifier: Apache-2.0
// publish --to notion: a folder of docs as the Markdown tree Notion's import takes, as a folder or a deterministic zip.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { toPlainText } from '@portable-doc/text';
import { main } from './index.js';
import { addresses, isRelative, target } from './link-list.js';
import { notionPages, pageName } from './publish-notion.js';
import { unzip } from './zip.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-notion-')));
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

// Four docs in two levels: the guide (a callout) links Setup and Tides; Tides' title has : and /, and holds a toggle;
// guide/index.json names the guide/ folder's page and shows a map; Setup is a checklist linking back up.
const HARBOUR = {
  'src/index.json': {
    title: 'Harbour guide',
    blocks: [
      { type: 'callout', tone: 'success', title: 'Before you sail', content: text('Check the tide table.') },
      { type: 'paragraph', content: [...text('Read the '), ...text('setup steps', './guide/setup.json#first'), ...text(' and the '), ...text('tides', './tides.json'), ...text('.')] },
    ],
  },
  'src/tides.json': {
    title: 'Tides: high/low',
    blocks: [
      { type: 'expandable', summary: 'Spring tides', blocks: [{ type: 'paragraph', content: text('They come twice a month.') }] },
      { type: 'paragraph', content: text('Back to the guide', './index.json') },
    ],
  },
  'src/guide/index.json': {
    title: 'Moorings',
    blocks: [
      { type: 'paragraph', content: text('Where to tie up.') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'paragraph', content: text('Mind the tides', '../tides.json') },
    ],
  },
  'src/guide/setup.json': {
    title: 'Setup',
    blocks: [
      { type: 'list', task: true, items: [{ checked: true, text: 'Fill the fuel tank' }, { checked: false, text: 'Check the lines' }] },
      { type: 'paragraph', content: text('Moorings', './index.json') },
    ],
  },
  'src/guide/img/map.png': png,
};
const TREE = ['Harbour guide.md', 'Moorings.md', 'Moorings/Setup.md', 'Moorings/map.png', 'Tides high low.md'];

test('--to notion writes <Title>.md pages, a subfolder as its index page with its docs in a folder of that name, images beside them, links as .md paths', async () => {
  const dir = folder(HARBOUR);
  const r = await run(['publish', 'src', '--to', 'notion', '-o', 'out'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /4 pages and 1 image written for notion/);
  const files = fs.readdirSync(path.join(dir, 'out'), { recursive: true }).filter((rel) => fs.statSync(path.join(dir, 'out', rel)).isFile() && !rel.startsWith('.'));
  assert.deepEqual(files.map((rel) => rel.split(path.sep).join('/')).sort(), TREE);
  assert.equal(read(dir, 'out/Harbour guide.md'), '# Harbour guide\n\n> ✅ **Before you sail**\n> Check the tide table.\n\nRead the [setup steps](./Moorings/Setup.md) and the [tides](./Tides%20high%20low.md).\n');
  assert.equal(read(dir, 'out/Tides high low.md'), '# Tides: high/low\n\n- ▸ Spring tides\n\n  They come twice a month.\n\n[Back to the guide](./Harbour%20guide.md)\n');
  assert.equal(read(dir, 'out/Moorings.md'), '# Moorings\n\nWhere to tie up.\n\n![A map](./Moorings/map.png)\n\n[Mind the tides](./Tides%20high%20low.md)\n');
  assert.equal(read(dir, 'out/Moorings/Setup.md'), '# Setup\n\n- [x] Fill the fuel tank\n- [ ] Check the lines\n\n[Moorings](../Moorings.md)\n');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'out/Moorings/map.png')), png);
});

test('-o <name>.zip writes the same tree as one zip, sorted, and two runs give identical bytes', async () => {
  const dir = folder(HARBOUR);
  assert.equal((await run(['publish', 'src', '--to', 'notion', '-o', 'one.zip'], dir)).status, 0);
  assert.equal((await run(['publish', 'src', '--to', 'notion', '-o', 'two.zip'], dir)).status, 0);
  const bytes = fs.readFileSync(path.join(dir, 'one.zip'));
  assert.ok(bytes.equals(fs.readFileSync(path.join(dir, 'two.zip'))), 'two runs differ');
  const entries = unzip(bytes);
  assert.deepEqual(entries.map((e) => e.name), TREE);
  assert.equal(entries[1].data.toString('utf8'), '# Moorings\n\nWhere to tie up.\n\n![A map](./Moorings/map.png)\n\n[Mind the tides](./Tides%20high%20low.md)\n');
  const dry = await run(['publish', 'src', '--to', 'notion', '-o', 'three.zip', '--dry-run'], dir);
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(dry.stdout, TREE.map((name) => `would write three.zip:${name}\n`).join(''));
  assert.equal(fs.existsSync(path.join(dir, 'three.zip')), false);
  // A file there that is not a zip is kept, unless --force.
  fs.writeFileSync(path.join(dir, 'notes.zip'), 'my notes');
  const kept = await run(['publish', 'src', '--to', 'notion', '-o', 'notes.zip'], dir);
  assert.equal(kept.status, 1);
  assert.match(kept.stderr, /not a zip publish wrote; not overwritten/);
  assert.equal(read(dir, 'notes.zip'), 'my notes');
  assert.equal((await run(['publish', 'src', '--to', 'notion', '-o', 'notes.zip', '--force'], dir)).status, 0);
  assert.ok(fs.readFileSync(path.join(dir, 'notes.zip')).equals(bytes));
  assert.equal((await run(['publish', 'src', '--to', 'notion', '-o', 'x.zip', '--watch'], dir)).status, 2);
});

test('titles become file names every platform takes, and a clash in one folder is numbered', () => {
  assert.equal(pageName('Tides: high/low'), 'Tides high low');
  assert.equal(pageName('a\\b*c?"d"<e>|f'), 'a b c d e f');
  assert.equal(pageName('  ..hidden. '), 'hidden');
  assert.equal(pageName('CON'), 'CON_');
  assert.equal(pageName('x'.repeat(150)).length, 100);
  const { pages } = notionPages([
    { id: 'a', title: 'Notes' },
    { id: 'b', title: 'notes' },
    { id: 'c', title: 'Plan/Notes' },
    { id: 'notes/index', title: 'Notes' },
    { id: 'notes/x', title: 'Inside' },
  ]);
  assert.deepEqual(
    [...pages].map(([id, p]) => [id, p.file]),
    [['a', 'Notes.md'], ['b', 'notes 2.md'], ['c', 'Plan Notes.md'], ['notes/index', 'Notes 3.md'], ['notes/x', 'Notes 3/Inside.md']],
  );
});

test('importing the unzipped tree with import --notion gives docs with the same words and working links', async () => {
  const dir = folder(HARBOUR);
  assert.equal((await run(['publish', 'src', '--to', 'notion', '-o', 'notion.zip'], dir)).status, 0);
  for (const { name, data } of unzip(fs.readFileSync(path.join(dir, 'notion.zip')))) {
    fs.mkdirSync(path.dirname(path.join(dir, 'unzipped', name)), { recursive: true });
    fs.writeFileSync(path.join(dir, 'unzipped', name), data);
  }
  const r = await run(['import', 'unzipped', '-o', 'back', '--notion'], dir);
  assert.equal(r.status, 0, r.stderr);
  const back = (rel) => JSON.parse(read(dir, `back/${rel}`));
  const words = (doc) => toPlainText(doc).replace(/\s+/g, ' ').trim();
  // Each string a doc's blocks hold (text, a callout's title, a toggle's summary), as the words to find again.
  const strings = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? [v.value, v.title, v.summary, v.text].filter((x) => typeof x === 'string').concat(strings(v.content ?? v.children ?? v.blocks ?? v.items ?? [])) : []);
  const pairs = [['Harbour guide.json', 'src/index.json'], ['Tides high low.json', 'src/tides.json'], ['Moorings.json', 'src/guide/index.json'], ['Moorings/Setup.json', 'src/guide/setup.json']];
  for (const [rel, from] of pairs) {
    const doc = back(rel);
    const src = JSON.parse(read(dir, from));
    assert.equal(doc.title, src.title, rel);
    for (const s of strings(src.blocks).map((x) => x.trim()).filter(Boolean)) assert.ok(words(doc).includes(s), `${rel}: ${s}`);
  }
  // Each link between docs comes back pointing at the doc it named.
  const linked = (rel) =>
    addresses(back(rel).blocks)
      .filter((a) => isRelative(a.href) && /\.json$/i.test(target(a.href)))
      .map((a) => path.relative(path.join(dir, 'back'), path.resolve(path.dirname(path.join(dir, 'back', rel)), target(a.href))).split(path.sep).join('/'));
  assert.deepEqual(linked('Harbour guide.json'), ['Moorings/Setup.json', 'Tides high low.json']);
  assert.deepEqual(linked('Tides high low.json'), ['Harbour guide.json']);
  assert.deepEqual(linked('Moorings.json'), ['Tides high low.json']);
  assert.deepEqual(linked('Moorings/Setup.json'), ['Moorings.json']);
  for (const [rel] of pairs) for (const to of linked(rel)) assert.ok(fs.existsSync(path.join(dir, 'back', to)), `${rel} -> ${to}`);
});
