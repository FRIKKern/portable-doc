// SPDX-License-Identifier: Apache-2.0
// publish --to docsify: a folder of docs as a Docsify site, README.md, pages, _sidebar.md, index.html and images.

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

// Three docs in guide/: the index links Setup, Setup links a heading of Tides, shows an image and a note, Tides links the index back.
const GUIDE = {
  'src/guide/index.json': { title: 'Guide', blocks: [{ type: 'paragraph', content: text('Setup', './setup.json') }] },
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
      { type: 'paragraph', content: text('Back to the guide', './index.json') },
    ],
  },
};

test('--to docsify writes README.md, two pages, _sidebar.md in outline order, the image and index.html; import reads it back', async () => {
  const dir = folder(GUIDE);
  const r = await run(['publish', 'src', '--to', 'docsify', '-o', 'site', '--name', 'Harbour <docs>'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image, _sidebar\.md and index\.html written for docsify/);
  assert.equal(read(dir, 'site/guide/README.md'), '---\ntitle: Guide\n---\n[Setup](/guide/setup.md)\n');
  const setup = read(dir, 'site/guide/setup.md');
  assert.match(setup, /^---\ntitle: Setup\n---\n\[High tides\]\(\/guide\/tides\.md#high-water\)\n\n!\[A map\]\(\.\/img\/map\.png\)\n\n> \[!NOTE\]\n>\n> Check the chart\.\n$/);
  assert.match(read(dir, 'site/guide/tides.md'), /\[Back to the guide\]\(\/guide\/README\.md\)\n$/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'site/guide/img/map.png')), png);
  assert.equal(read(dir, 'site/_sidebar.md'), '- guide\n  - [Guide](/guide/README.md)\n  - [Setup](/guide/setup.md)\n  - [High tides](/guide/tides.md)\n');
  const html = read(dir, 'site/index.html');
  assert.match(html, /<title>Harbour &#60;docs&#62;<\/title>/);
  assert.match(html, /name: "Harbour \\u003cdocs>",\n\s*loadSidebar: true,\n\s*homepage: "guide\/README\.md"/);
  assert.match(html, /docsify@4\.13\.1\/lib\/docsify\.min\.js/);
  assert.match(html, /docsify@4\.13\.1\/lib\/plugins\/front-matter\.min\.js/);
  assert.match(html, /docsify-plugin-flexible-alerts@1\.1\.1/);

  // The Docsify import reads the site back: the same docs, titles and blocks, in the sidebar's order.
  const back = await run(['import', 'site', '-o', 'back'], dir);
  assert.equal(back.status, 0, back.stderr);
  for (const [i, [page, src]] of Object.entries([['guide/README', 'src/guide/index.json'], ['guide/setup', 'src/guide/setup.json'], ['guide/tides', 'src/guide/tides.json']])) {
    const doc = JSON.parse(read(dir, `back/${page}.json`));
    assert.equal(doc.title, GUIDE[src].title, page);
    assert.deepEqual(doc.blocks.map((b) => b.type), GUIDE[src].blocks.map((b) => b.type), page);
    assert.equal(doc.meta.order, Number(i) + 1, page);
  }
  const tides = JSON.parse(read(dir, 'back/guide/tides.json'));
  assert.match(JSON.stringify(tides.blocks[1]), /"href":"\.\/README\.json"/);
});

test('--docsify-ids writes ?id=anchor; a top index doc is README.md and index.html needs no homepage', async () => {
  const dir = folder({ 'src/index.json': { title: 'Home', blocks: [{ type: 'paragraph', content: text('Water', './tides.json#high-water') }] }, 'src/tides.json': GUIDE['src/guide/tides.json'] });
  const r = await run(['publish', 'src', '--to', 'docsify', '-o', 'site', '--docsify-ids'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(dir, 'site/README.md'), /\[Water\]\(\/tides\.md\?id=high-water\)/);
  assert.equal(read(dir, 'site/_sidebar.md'), '- [Home](/README.md)\n- [High tides](/tides.md)\n');
  assert.doesNotMatch(read(dir, 'site/index.html'), /homepage/);
  assert.match(read(dir, 'site/index.html'), /name: "src"/);
});

test('--to docsify: index.html is kept unless --force; a hand-written page is not overwritten; --dry-run lists; --docsify-ids is for docsify', async () => {
  const dir = folder(GUIDE);
  fs.mkdirSync(path.join(dir, 'site/guide'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'site/index.html'), '<p>Mine</p>\n');
  fs.writeFileSync(path.join(dir, 'site/guide/setup.md'), 'Written by hand.\n');
  const refused = await run(['publish', 'src', '--to', 'docsify', '-o', 'site'], dir);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /setup\.md: publish did not write it, or it changed since; not overwritten \(--force overwrites it\)/);
  assert.equal(read(dir, 'site/guide/setup.md'), 'Written by hand.\n');

  const dry = await run(['publish', 'src', '--to', 'docsify', '-o', 'site', '--dry-run'], dir);
  assert.equal(dry.status, 1);
  const would = (rel) => `would write ${path.join('site', rel)}`;
  assert.deepEqual(dry.stdout.trim().split('\n').sort(), [would('_sidebar.md'), would('guide/README.md'), would('guide/img/map.png'), would('guide/tides.md')].sort());

  fs.unlinkSync(path.join(dir, 'site/guide/setup.md'));
  const kept = await run(['publish', 'src', '--to', 'docsify', '-o', 'site'], dir);
  assert.equal(kept.status, 0, kept.stderr);
  assert.equal(read(dir, 'site/index.html'), '<p>Mine</p>\n');
  assert.match(kept.stderr, /1 image and _sidebar\.md written for docsify/);

  const forced = await run(['publish', 'src', '--to', 'docsify', '-o', 'site', '--force'], dir);
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(read(dir, 'site/index.html'), /window\.\$docsify/);

  const misused = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'docs-site', '--docsify-ids'], dir);
  assert.equal(misused.status, 2);
  assert.match(misused.stderr, /--docsify-ids is for --to docsify/);
});
