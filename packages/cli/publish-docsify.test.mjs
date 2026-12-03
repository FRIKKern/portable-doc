// SPDX-License-Identifier: Apache-2.0
// publish --to docsify: a folder of docs as a Docsify site, README.md, pages at their paths, _sidebar.md, the image and index.html.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { DOCSIFY } from './publish-docsify.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-docsify-')));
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

// Three docs: the index links a heading of Setup, Setup links High tides and shows an image and a callout.
const HARBOUR = {
  'src/index.json': { title: 'Harbour guide', blocks: [{ type: 'paragraph', content: text('Setup', './guide/setup.json#install') }] },
  'src/guide/setup.json': {
    title: 'Setup',
    blocks: [
      { id: 'install', type: 'heading', level: 2, content: text('Install') },
      { type: 'paragraph', content: text('High tides', '../harbour/tides.json') },
      { type: 'image', src: './img/map.png', alt: 'A map' },
      { type: 'callout', tone: 'info', content: text('Mind the tide.') },
    ],
  },
  'src/guide/img/map.png': png,
  'src/harbour/tides.json': { title: 'High tides', blocks: [{ type: 'paragraph', content: text('Back to the guide', '../index.json') }] },
};

test('--to docsify writes README.md, pages at their paths, the image, _sidebar.md in outline order and index.html; the Docsify import reads it back', async () => {
  const dir = folder(HARBOUR);
  const r = await run(['publish', 'src', '--to', 'docsify', '-o', 'site', '--name', 'Harbour <guide>'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image, index\.html and _sidebar\.md written for docsify/);
  assert.match(read(dir, 'site/README.md'), /^---\ntitle: Harbour guide\n---\n\[Setup\]\(\.\/guide\/setup\.md#install\)\n$/);
  const setup = read(dir, 'site/guide/setup.md');
  assert.match(setup, /\[High tides\]\(\.\.\/harbour\/tides\.md\)/);
  assert.match(setup, /!\[A map\]\(\.\/img\/map\.png\)/);
  assert.match(setup, /> \[!NOTE\]\n>\n> Mind the tide\./);
  assert.match(read(dir, 'site/harbour/tides.md'), /\[Back to the guide\]\(\.\.\/README\.md\)/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'site/guide/img/map.png')), png);
  assert.equal(read(dir, 'site/_sidebar.md'), '- guide\n  - [Setup](/guide/setup.md)\n- harbour\n  - [High tides](/harbour/tides.md)\n- [Harbour guide](/README.md)\n');
  const html = read(dir, 'site/index.html');
  assert.match(html, /<title>Harbour &lt;guide&gt;<\/title>/);
  assert.match(html, /window\.\$docsify = \{"name":"Harbour &lt;guide&gt;","loadSidebar":true,"relativePath":true/);
  assert.ok(html.includes(`https://cdn.jsdelivr.net/npm/docsify@${DOCSIFY}/lib/docsify.min.js`));
  assert.equal(read(dir, 'site/.nojekyll'), '');

  // The Docsify import reads each page back: the same titles and blocks, links to the same docs, the sidebar's order.
  const back = await run(['import', 'site', '-o', 'back'], dir);
  assert.equal(back.status, 0, back.stderr);
  const pages = { 'README.json': 'src/index.json', 'guide/setup.json': 'src/guide/setup.json', 'harbour/tides.json': 'src/harbour/tides.json' };
  const order = [];
  for (const [page, src] of Object.entries(pages)) {
    const doc = JSON.parse(read(dir, `back/${page}`));
    assert.equal(doc.title, HARBOUR[src].title, page);
    assert.deepEqual(doc.blocks.map((b) => b.type), HARBOUR[src].blocks.map((b) => b.type), page);
    order.push([doc.meta.order, page]);
  }
  assert.deepEqual(order.sort().map(([, page]) => page), ['guide/setup.json', 'harbour/tides.json', 'README.json']);
  assert.equal(JSON.parse(read(dir, 'back/README.json')).blocks[0].content[0].href, './guide/setup.json#install');
  assert.equal(JSON.parse(read(dir, 'back/harbour/tides.json')).blocks[0].content[0].href, '../README.json');
  assert.equal(JSON.parse(read(dir, 'back/guide/setup.json')).blocks[2].src, './img/map.png');
});

test('--to docsify: --docsify-ids, a doc named _sidebar gets -2, index.html kept unless --force, a hand-written page refused; --dry-run', async () => {
  const dir = folder({
    'src/index.json': { title: 'Start', blocks: [{ type: 'paragraph', content: text('Tides', './_sidebar.json#high-water') }] },
    'src/_sidebar.json': { title: 'Tides', blocks: [{ id: 'high-water', type: 'heading', level: 2, content: text('High water') }] },
  });
  fs.mkdirSync(path.join(dir, 'site'));
  fs.writeFileSync(path.join(dir, 'site/index.html'), '<p>Ours.</p>\n');
  fs.writeFileSync(path.join(dir, 'site/README.md'), 'Written by hand.\n');
  const refused = await run(['publish', 'src', '--to', 'docsify', '-o', 'site'], dir);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /README\.md: publish did not write it, or it changed since; not overwritten \(--force overwrites it\)/);

  const dry = await run(['publish', 'src', '--to', 'docsify', '-o', 'site', '--dry-run'], dir);
  assert.equal(dry.status, 1);
  assert.deepEqual(dry.stdout.trim().split('\n').sort(), ['would write site/.nojekyll', 'would write site/_sidebar-2.md', 'would write site/_sidebar.md']);

  const ids = await run(['publish', 'src', '--to', 'docsify', '-o', 'site', '--docsify-ids', '--force'], dir);
  assert.equal(ids.status, 0, ids.stderr);
  assert.equal(read(dir, 'site/README.md'), '---\ntitle: Start\n---\n[Tides](./_sidebar-2.md?id=high-water)\n');
  assert.match(read(dir, 'site/index.html'), /window\.\$docsify = \{"name":"src"/, '--force writes index.html over theirs');
  assert.equal(read(dir, 'site/_sidebar.md'), '- [Tides](/_sidebar-2.md)\n- [Start](/README.md)\n');

  fs.writeFileSync(path.join(dir, 'site/index.html'), '<p>Ours again.</p>\n');
  const again = await run(['publish', 'src', '--to', 'docsify', '-o', 'site'], dir);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(read(dir, 'site/index.html'), '<p>Ours again.</p>\n', 'an index.html already there is left as it is');

  const wrong = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--docsify-ids'], dir);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--docsify-ids is for --to docsify/);
});
