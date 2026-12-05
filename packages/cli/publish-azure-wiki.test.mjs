// SPDX-License-Identifier: Apache-2.0
// publish --to azure-devops-wiki: a folder of docs as an Azure DevOps wiki, encoded page names, .order files,
// [[_TOC_]], ::: mermaid, .attachments/ and links from the wiki's top.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { wikiName } from './publish-azure-wiki.js';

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
const tree = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter((rel) => fs.statSync(path.join(dir, rel)).isFile()).sort().map((rel) => [rel, fs.readFileSync(path.join(dir, rel))]));

// Three docs in two levels: the guide has a contents block, a diagram, { } < > in its words and a link to a heading
// of Setup; Setup shows a map and links back; High-water tides has a hyphen in its title.
const HARBOUR = {
  'src/index.json': {
    title: 'Harbour guide',
    blocks: [
      { type: 'toc', items: [{ text: 'Start', level: 2, anchor: 'start' }] },
      { type: 'paragraph', content: [...text('Read '), ...text('the first run', './guide/setup.json#first-run'), ...text(' first.')] },
      { type: 'diagram', source: 'graph TD\n  A-->B\n:::' },
      { type: 'paragraph', content: text('Fill {name} and <b>x</b> in.') },
    ],
  },
  'src/guide/setup.json': {
    title: 'Setup: first steps',
    blocks: [
      { id: 'first-run', type: 'heading', level: 2, content: text('First run') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'paragraph', content: text('Back home', '../index.json') },
    ],
  },
  'src/guide/img/map.png': png,
  'src/guide/tides.json': { title: 'High-water tides', blocks: [{ type: 'paragraph', content: text('Twice a day.') }] },
};

test('--to azure-devops-wiki writes encoded page names, a .order per folder, [[_TOC_]], ::: mermaid, .attachments/ and links from the top', async () => {
  const dir = folder(HARBOUR);
  const r = await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'wiki'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and \.order files written for azure-devops-wiki/);
  assert.equal(read(dir, 'wiki/.order'), 'guide\nHarbour-guide\n');
  assert.equal(read(dir, 'wiki/guide/.order'), 'Setup%3A-first-steps\nHigh%2Dwater-tides\n');
  const guide = read(dir, 'wiki/Harbour-guide.md');
  assert.match(guide, /^\[\[_TOC_\]\]\n/);
  assert.match(guide, /Read \[the first run\]\(\/guide\/Setup%3A-first-steps#first-run\) first\./);
  // A source line opening ::: would close the block: it gets a space.
  assert.match(guide, /\n::: mermaid\ngraph TD\n {2}A-->B\n :::\n:::\n/);
  assert.doesNotMatch(guide, /```/);
  assert.equal(read(dir, 'wiki/guide/Setup%3A-first-steps.md'), '## First run\n\n![A map](/.attachments/guide/img/map.png)\n\n[Back home](/Harbour-guide)\n');
  assert.equal(read(dir, 'wiki/guide/High%2Dwater-tides.md'), 'Twice a day.\n');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'wiki/.attachments/guide/img/map.png')), png);
});

test('{ } < > in the words stay text: the Markdown writer escapes what the wiki would read as HTML', async () => {
  const dir = folder(HARBOUR);
  assert.equal((await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'wiki'], dir)).status, 0);
  const guide = read(dir, 'wiki/Harbour-guide.md');
  assert.match(guide, /Fill \{name\} and \\<b>x\\<\/b> in\./);
  assert.doesNotMatch(guide, /(?<!\\)<\/?b>/);
});

test('an image at ../ outside the folder, or a symlink out of it, is refused and not copied', async () => {
  const dir = folder({
    'secret.png': png,
    'src/index.json': { title: 'Home', blocks: [{ type: 'image', src: '../secret.png', alt: 'Up' }, { type: 'image', src: './link.png', alt: 'Link' }] },
  });
  fs.symlinkSync(path.join(dir, 'secret.png'), path.join(dir, 'src/link.png'));
  const r = await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'wiki'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image \S*\.\.\/secret\.png\S* at \S+ is not a file in the folder; not copied/);
  assert.match(r.stderr, /image \S*\.\/link\.png\S* at \S+ is not a file in the folder; not copied/);
  assert.ok(!fs.existsSync(path.join(dir, 'wiki/.attachments')));
  assert.doesNotMatch(read(dir, 'wiki/Home.md'), /\.attachments/);
});

test('two runs give identical wikis; names clash to -2 and a page that shares a folder\'s name is its parent', async () => {
  const dir = folder(HARBOUR);
  assert.equal((await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'one'], dir)).status, 0);
  assert.equal((await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'two'], dir)).status, 0);
  assert.deepEqual(tree(path.join(dir, 'two')), tree(path.join(dir, 'one')));
  const clash = folder({
    'src/a.json': { title: 'Notes', blocks: [] },
    'src/b.json': { title: 'notes', blocks: [] },
    'src/c.json': { title: 'guide', blocks: [] },
    'src/guide/x.json': { title: 'X', blocks: [] },
  });
  assert.equal((await run(['publish', 'src', '--to', 'azure-devops-wiki', '-o', 'wiki'], clash)).status, 0);
  assert.equal(read(clash, 'wiki/.order'), 'Notes\nnotes-2\nguide\n');
  assert.equal(wikiName(' A/b: c-d? 100% '), 'A-b%3A-c%2Dd%3F-100%25');
});
