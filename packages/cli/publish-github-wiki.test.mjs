// SPDX-License-Identifier: Apache-2.0
// publish --to github-wiki: a folder of docs as a GitHub wiki, Home.md, hyphen-named pages, [[links]], images/ and _Sidebar.md.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-wiki-')));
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

// Three docs: the index links Setup, Setup links High tides and shows an image, High tides a [[setup]] wikilink back.
const HARBOUR = {
  'src/index.json': { title: 'Harbour guide', blocks: [{ type: 'paragraph', content: text('Setup', './guide/setup.json') }] },
  'src/guide/setup.json': { title: 'Setup', blocks: [{ type: 'paragraph', content: text('High tides', '../harbour/tides.json') }, { type: 'image', src: './img/map.png', alt: 'A map' }] },
  'src/guide/img/map.png': png,
  'src/harbour/tides.json': {
    title: 'High tides',
    blocks: [
      { id: 'high-water', type: 'heading', level: 2, content: text('High water') },
      { type: 'paragraph', content: [...text('Back to '), { type: 'wikilink', target: 'setup', children: text('Setup') }] },
    ],
  },
};

test('--to github-wiki writes Home.md, hyphen-named pages with [[links]], the image under images/ and _Sidebar.md in outline order; import reads it back', async () => {
  const dir = folder(HARBOUR);
  const r = await run(['publish', 'src', '--to', 'github-wiki', '-o', 'wiki'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and _Sidebar\.md written for github-wiki/);
  assert.equal(read(dir, 'wiki/Home.md'), '[[Setup]]\n');
  assert.equal(read(dir, 'wiki/Setup.md'), '[[High tides]]\n\n![A map](./images/guide/img/map.png)\n');
  assert.equal(read(dir, 'wiki/High-tides.md'), '## High water\n\nBack to [[Setup]]\n');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'wiki/images/guide/img/map.png')), png);
  assert.equal(read(dir, 'wiki/_Sidebar.md'), '- guide\n  - [[Setup]]\n- harbour\n  - [[High tides]]\n- [[Harbour guide|Home]]\n');

  // The wiki import reads each page back: the same blocks, each [[link]] a link to the doc of a page the wiki holds.
  const back = await run(['import', 'wiki', '-o', 'back'], dir);
  assert.equal(back.status, 0, back.stderr);
  const pages = { Home: 'src/index.json', Setup: 'src/guide/setup.json', 'High-tides': 'src/harbour/tides.json' };
  const hrefs = [];
  for (const [page, src] of Object.entries(pages)) {
    const doc = JSON.parse(read(dir, `back/${page}.json`));
    assert.deepEqual(doc.blocks.map((b) => b.type), HARBOUR[src].blocks.map((b) => b.type), page);
    for (const b of doc.blocks) for (const n of b.content ?? []) if (n.type === 'link') hrefs.push(n.href);
  }
  assert.deepEqual(hrefs, ['./Setup.json', './High-tides.json', './Setup.json']);
  for (const href of hrefs) assert.ok(fs.existsSync(path.join(dir, 'back', href)), href);
  assert.equal(JSON.parse(read(dir, 'back/Setup.json')).blocks[1].src, './images/guide/img/map.png');
});

test('--to github-wiki: [[words|Page#anchor]], -2 on a clash, a Markdown link in a table, an unknown [[page]] kept; --dry-run and --force', async () => {
  const dir = folder({
    'src/a.json': {
      title: 'Start',
      blocks: [
        { type: 'paragraph', content: [...text('Read', './b.json#high-water'), ...text(' or '), { type: 'wikilink', target: 'Nowhere', children: text('Nowhere') }] },
        { type: 'table', rows: [[text('Low', './c.json')]] },
      ],
    },
    'src/b.json': { title: 'Tides', blocks: [{ id: 'high-water', type: 'heading', level: 2, content: text('High water') }] },
    'src/c.json': { title: 'tides', blocks: [{ type: 'paragraph', content: text('Low water.') }] },
  });
  fs.mkdirSync(path.join(dir, 'wiki'));
  fs.writeFileSync(path.join(dir, 'wiki/Home.md'), 'Written by hand.\n');
  const refused = await run(['publish', 'src', '--to', 'github-wiki', '-o', 'wiki'], dir);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Home\.md: publish did not write it, or it changed since; not overwritten \(--force overwrites it\)/);
  assert.equal(read(dir, 'wiki/Home.md'), 'Written by hand.\n');

  const dry = await run(['publish', 'src', '--to', 'github-wiki', '-o', 'wiki', '--dry-run'], dir);
  assert.equal(dry.status, 1);
  assert.deepEqual(dry.stdout.trim().split('\n').sort(), ['would write wiki/Tides.md', 'would write wiki/_Sidebar.md', 'would write wiki/tides-2.md']);

  const forced = await run(['publish', 'src', '--to', 'github-wiki', '-o', 'wiki', '--force'], dir);
  assert.equal(forced.status, 0, forced.stderr);
  const home = read(dir, 'wiki/Home.md');
  assert.match(home, /^\[\[Read\|Tides#high-water\]\] or \[\[Nowhere\]\]\n/);
  assert.match(home, /\| \[Low\]\(\.\/tides-2\) \|/);
  assert.equal(read(dir, 'wiki/_Sidebar.md'), '- [[Start|Home]]\n- [[Tides]]\n- [[tides|tides 2]]\n');
});
