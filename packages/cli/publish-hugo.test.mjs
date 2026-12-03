// SPDX-License-Identifier: Apache-2.0
// publish --to hugo: a folder of docs as a Hugo content tree, _index.md, front matter weights, ref links and images.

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
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-hugo-')));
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

// Three docs in guide/: the index links Setup, Setup links a heading of Tides and shows an image, Tides links the index back.
const GUIDE = {
  'src/guide/index.json': { title: 'Guide', blocks: [{ type: 'paragraph', content: text('Setup', './setup.json') }] },
  'src/guide/setup.json': {
    title: 'Setup',
    meta: { date: '2026-12-01', draft: true, tags: ['boats', 'tides'] },
    blocks: [{ type: 'paragraph', content: text('High tides', './tides.json#high-water') }, { type: 'image', src: './img/map.png', alt: 'A map' }],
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

test('--to hugo writes content/ with _index.md, weights in outline order, ref links and the image under static/; import reads it back', async () => {
  const dir = folder(GUIDE);
  const r = await run(['publish', 'src', '--to', 'hugo', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages and 1 image written for hugo/);
  assert.equal(read(dir, 'site/content/guide/_index.md'), '+++\ntitle = "Guide"\nweight = 1\n+++\n[Setup]({{< ref "/guide/setup.md" >}})\n');
  assert.equal(
    read(dir, 'site/content/guide/setup.md'),
    '+++\ntitle = "Setup"\ndate = 2026-12-01\ndraft = true\ntags = ["boats", "tides"]\nweight = 2\n+++\n[High tides]({{< ref "/guide/tides.md#high-water" >}})\n\n![A map](/guide/img/map.png)\n',
  );
  assert.equal(read(dir, 'site/content/guide/tides.md'), '+++\ntitle = "High tides"\nweight = 3\n+++\n## High water\n\n[Back to the guide]({{< ref "/guide/_index.md" >}})\n');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'site/static/guide/img/map.png')), png);
  assert.equal(fs.existsSync(path.join(dir, 'site/sidebars.js')), false);

  // The Markdown import reads each page back: the same blocks, title and meta, the weight beside them.
  const back = await run(['import', 'site/content', '-o', 'back'], dir);
  assert.equal(back.status, 0, back.stderr);
  for (const [page, src] of Object.entries({ 'guide/_index': 'src/guide/index.json', 'guide/setup': 'src/guide/setup.json', 'guide/tides': 'src/guide/tides.json' })) {
    const doc = JSON.parse(read(dir, `back/${page}.json`));
    assert.deepEqual(doc.blocks.map((b) => b.type), GUIDE[src].blocks.map((b) => b.type), page);
    assert.equal(doc.title, GUIDE[src].title, page);
  }
  const setup = JSON.parse(read(dir, 'back/guide/setup.json'));
  assert.deepEqual([setup.meta.date, setup.meta.draft, setup.meta.tags, setup.meta.weight], ['2026-12-01', true, ['boats', 'tides'], 2]);
  assert.equal(setup.blocks[1].src, '/guide/img/map.png');
});

test('--bundles puts each page in its bundle with its image beside it; --menu puts the top pages in the main menu', async () => {
  const dir = folder({ ...GUIDE, 'src/about.json': { title: 'About', blocks: [{ type: 'paragraph', content: text('The guide', './guide/index.json') }] } });
  const r = await run(['publish', 'src', '--to', 'hugo', '-o', 'site', '--bundles', '--menu'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(dir, 'site/content/guide/setup/index.md'), /\[High tides\]\(\{\{< ref "\/guide\/tides\/index\.md#high-water" >\}\}\)\n\n!\[A map\]\(\.\/img\/map\.png\)\n$/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'site/content/guide/setup/img/map.png')), png);
  assert.equal(fs.existsSync(path.join(dir, 'site/static')), false);
  // Outline order, by file name: about.json, then guide/ (index, setup, tides); the folder's _index.md and about are at the top.
  assert.equal(read(dir, 'site/content/guide/_index.md'), '+++\ntitle = "Guide"\nweight = 2\nmenus = "main"\n+++\n[Setup]({{< ref "/guide/setup/index.md" >}})\n');
  assert.equal(read(dir, 'site/content/about/index.md'), '+++\ntitle = "About"\nweight = 1\nmenus = "main"\n+++\n[The guide]({{< ref "/guide/_index.md" >}})\n');
  assert.doesNotMatch(read(dir, 'site/content/guide/tides/index.md'), /menus/);
});

test('--to hugo: a hand-written page is not overwritten without --force; --dry-run lists; --bundles is for hugo', async () => {
  const dir = folder(GUIDE);
  fs.mkdirSync(path.join(dir, 'site/content/guide'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'site/content/guide/setup.md'), 'Written by hand.\n');
  const refused = await run(['publish', 'src', '--to', 'hugo', '-o', 'site'], dir);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /setup\.md: publish did not write it, or it changed since; not overwritten \(--force overwrites it\)/);
  assert.equal(read(dir, 'site/content/guide/setup.md'), 'Written by hand.\n');

  const dry = await run(['publish', 'src', '--to', 'hugo', '-o', 'site', '--dry-run'], dir);
  assert.equal(dry.status, 1);
  const would = (rel) => `would write ${path.join('site', rel)}`;
  assert.deepEqual(dry.stdout.trim().split('\n').sort(), [would('content/guide/_index.md'), would('content/guide/tides.md'), would('static/guide/img/map.png')].sort());

  const forced = await run(['publish', 'src', '--to', 'hugo', '-o', 'site', '--force'], dir);
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(read(dir, 'site/content/guide/setup.md'), /^\+\+\+\ntitle = "Setup"/);

  const misused = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'docs-site', '--bundles'], dir);
  assert.equal(misused.status, 2);
  assert.match(misused.stderr, /--bundles and --menu are for --to hugo/);
});
