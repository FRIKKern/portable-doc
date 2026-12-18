// SPDX-License-Identifier: Apache-2.0
// publish --to azure-devops-wiki: a folder of docs as an Azure DevOps wiki, pages, .order files, [[_TOC_]], ::: mermaid, attachments.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { azureDoc, azurePages, azureText } from './publish-azure-wiki.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-azure-')));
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

// Three docs in two levels: the top index (a contents block, a diagram, words Azure or HTML would read), guide/index and guide/setup.
const WIKI = {
  'src/index.json': {
    title: 'Harbour-side Home',
    blocks: [
      { type: 'toc', items: [{ text: 'Tides', level: 2 }] },
      { type: 'paragraph', content: text('Install it', './guide/setup.json#install') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'diagram', source: 'graph TD\n  A-->B', caption: 'Boats in' },
      { type: 'paragraph', content: text('Type { } <b>bold</b> or #42 as words') },
      { type: 'paragraph', content: text('::: mermaid is words too') },
    ],
  },
  'src/img/map.png': png,
  'src/guide/index.json': { title: 'User Guide', blocks: [{ type: 'paragraph', content: text('Back home', '../index.json') }] },
  'src/guide/setup.json': {
    title: 'Set up #1',
    blocks: [
      { id: 'install', type: 'heading', level: 2, content: text('Install') },
      { type: 'image', src: '../img/map.png', alt: 'Map again' },
    ],
  },
};

test('--to azure-devops-wiki writes encoded page names, a .order per folder, [[_TOC_]], ::: mermaid, attachments and wiki-path links', async () => {
  const dir = folder(WIKI);
  const r = await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'wiki'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and \.order files written for azure-devops-wiki/);
  assert.deepEqual(Object.keys(tree(path.join(dir, 'wiki'))).filter((f) => !f.startsWith('.portable-doc')), [
    '.attachments/img/map.png',
    '.order',
    'Harbour%2Dside-Home.md',
    'User-Guide.md',
    'User-Guide/.order',
    'User-Guide/Set-up-%231.md',
  ]);
  // The home page first at the top, the guide's index as the folder's own page, its other docs in its folder.
  assert.equal(read(dir, 'wiki/.order'), 'Harbour%2Dside-Home\nUser-Guide\n');
  assert.equal(read(dir, 'wiki/User-Guide/.order'), 'Set-up-%231\n');
  const home = read(dir, 'wiki/Harbour%2Dside-Home.md');
  assert.match(home, /^\[\[_TOC_\]\]\n\n\[Install it\]\(\/User-Guide\/Set-up-%231#install\)\n\n!\[A map\]\(\/\.attachments\/img\/map\.png\)\n/);
  assert.match(home, /\n::: mermaid\ngraph TD\n {2}A-->B\n:::\n\n\*Boats in\*\n/);
  assert.doesNotMatch(home, /```/);
  // { } < > stay words: no tag reaches the page; #42 is no work item and ::: opens no block.
  assert.match(home, /\nType \{ \} \\<b>bold\\<\/b> or \\#42 as words\n/);
  assert.doesNotMatch(home, /(?<!\\)<b>/);
  assert.match(home, /\n\\::: mermaid is words too\n/);
  assert.match(read(dir, 'wiki/User-Guide.md'), /\[Back home\]\(\/Harbour%2Dside-Home\)/);
  assert.match(read(dir, 'wiki/User-Guide/Set-up-%231.md'), /!\[Map again\]\(\/\.attachments\/img\/map\.png\)/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'wiki/.attachments/img/map.png')), png);
});

test('two runs give identical wikis', async () => {
  const dir = folder(WIKI);
  assert.equal((await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'one'], dir)).status, 0);
  assert.equal((await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'two'], dir)).status, 0);
  assert.deepEqual(tree(path.join(dir, 'two')), tree(path.join(dir, 'one')));
});

test('an image by ../ or through a symlink out of the folder is not copied', async () => {
  const dir = folder({
    'away.png': png,
    'src/index.json': { title: 'Out', blocks: [{ type: 'image', src: '../away.png', alt: 'Up' }, { type: 'image', src: './link.png', alt: 'Linked' }] },
  });
  fs.symlinkSync(path.join(dir, 'away.png'), path.join(dir, 'src/link.png'));
  const r = await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'wiki'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image \.\.\/away\.png at \/blocks\/0 is not a file in the folder; not copied/);
  assert.match(r.stderr, /image \.\/link\.png at \/blocks\/1 is not a file in the folder; not copied/);
  assert.equal(fs.existsSync(path.join(dir, 'wiki/.attachments')), false);
});

test('azureText escapes #<digits> outside code spans, an opener with no closer as long cut to the longest later run', () => {
  assert.equal(azureText('#1 (#2 ](#3 a#4 #x'), '\\#1 (\\#2 ](#3 a#4 #x');
  assert.equal(azureText('`#1` #2'), '`#1` \\#2');
  assert.equal(azureText('``#1` #2'), '``#1` \\#2');
  assert.equal(azureText('`#1`` #2'), '`#1`` \\#2');
  assert.equal(azureText('a ```#1` #2 `` #3 ``'), 'a ```#1` #2 `` \\#3 ``');
  assert.equal(azureText('`` #1 ` #2 ``` #3 `'), '`` #1 ` \\#2 ``` #3 `');
  assert.equal(azureText('::: #1\r\n\u2028#2 \u2029#3 `\ud800` #4\u00a0#5'), '\\::: \\#1\r\n\u2028\\#2 \u2029\\#3 `\ud800` \\#4\u00a0\\#5');
  assert.equal(azureText(''), '');
  assert.equal(azureText('\n\n'), '\n\n');
});

test('azureText reads a long run of backticks, and runs of many lengths, in linear time', () => {
  const run = '`'.repeat(4000);
  assert.equal(underBudget(250, () => azureText(`#1 ${run}a #2`)), `\\#1 ${run}a \\#2`);
  const lengths = Array.from({ length: 300 }, (_, i) => '`'.repeat(i + 2)).join('a');
  const pairs = '`a'.repeat(20_000);
  assert.equal(underBudget(250, () => azureText(`#1 ${lengths}${pairs} #2`)), `\\#1 ${lengths}${pairs} \\#2`);
  // Each run of 300, 299, … 1 backticks closes at the next one, so the # after every second run is outside code.
  const falling = (escape) => Array.from({ length: 300 }, (_, i) => `${'`'.repeat(300 - i)} ${escape && i % 2 ? '\\' : ''}#${i}`).join(' ');
  assert.equal(underBudget(250, () => azureText(`a ${falling(false)}`)), `a ${falling(true)}`);
});

test('azureDoc cuts a diagram source holding a long run of line ends in linear time', () => {
  const lines = '\n'.repeat(100_000);
  assert.equal(underBudget(250, () => azureDoc([{ type: 'diagram', source: `${lines}a${lines}` }])), `::: mermaid\n${lines}a\n:::\n`);
});

test('azurePages writes a .order for a folder of many pages in linear time', () => {
  const docs = Array.from({ length: 60_000 }, (_, i) => ({ id: `d${i}`, title: `Page ${i}` }));
  const { orders } = underBudget(250, () => azurePages(docs, docs.map((d) => ({ id: d.id }))));
  assert.deepEqual([...orders.keys()], ['.order']);
  assert.equal(orders.get('.order'), `${docs.map((d) => d.title.replace(/ /g, '-')).join('\n')}\n`);
});

test('azurePages writes the .order files of many pages deep in one folder path in linear time', () => {
  const d = 1000;
  const docs = Array.from({ length: d }, (_, i) => ({ id: `${'a/'.repeat(d)}${i}`, title: `P${i}` }));
  const { orders } = underBudget(250, () => azurePages(docs, docs.map((doc) => ({ id: doc.id }))));
  const dirs = Array.from({ length: d + 1 }, (_, i) => Array(i).fill('a').join('/'));
  assert.deepEqual(
    [...orders],
    dirs.map((dir, i) => [dir === '' ? '.order' : `${dir}/.order`, i < d ? 'a\n' : `${docs.map((doc) => doc.title).join('\n')}\n`]),
  );
});
