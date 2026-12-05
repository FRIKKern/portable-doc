// SPDX-License-Identifier: Apache-2.0
// publish --to vitepress: a folder of docs as a VitePress site source, pages, containers, clean links, public/ and the sidebar.

import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, mock, test } from 'node:test';
import { main } from './index.js';

const t = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function folder(docs) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-vitepress-')));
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
    r.status = await main(args, { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  return r;
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

// Three docs in two levels: the root index links Setup in Guide/, which has a warning callout, code tabs, tabs and
// an image, and links a heading of Tides; Tides holds words Vue would read as an expression or a tag.
const SITE = {
  'src/index.json': { title: 'Home', meta: { description: 'Start here' }, blocks: [para(t('Read '), t('Setup', './Guide/setup.json'))] },
  'src/Guide/setup.json': {
    title: 'Setup',
    blocks: [
      { type: 'callout', tone: 'warning', title: 'Back up', content: [t('Save first.')] },
      { type: 'code-tabs', tabs: [{ label: 'npm', language: 'sh', value: 'npm i {{ x }}' }, { label: 'pnpm', language: 'sh', value: 'pnpm add x' }] },
      { type: 'tabs', tabs: [{ label: 'Mac', blocks: [para(t('Open Terminal.'))] }] },
      para(t('High tides', './tides.json#high-water')),
      { type: 'image', src: './img/map.png', alt: 'A map' },
    ],
  },
  'src/Guide/img/map.png': png,
  'src/Guide/tides.json': {
    title: 'Tides',
    blocks: [{ id: 'high-water', type: 'heading', level: 2, content: [t('High water')] }, para(t('Use {{ name }} when 1 < 2 and <Card> > 0.')), para(t('Home', '../index.json'))],
  },
};

test('--to vitepress writes pages with front matter, containers, a code group, clean links, public/ and .vitepress/sidebar.json; no program is run', async () => {
  const dir = folder(SITE);
  // Every way of running a program, counted: publish runs none (VitePress is not installed or built).
  const ran = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'].map((name) => mock.method(cp, name, () => assert.fail(`${name} was called`)));
  syncBuiltinESMExports();
  let r;
  let again;
  try {
    r = await run(['publish', 'src', '--to', 'vitepress', '-o', 'site'], dir);
    again = await run(['publish', 'src', '--to', 'vitepress', '-o', 'site2'], dir);
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.deepEqual(
    ran.map((m) => m.mock.callCount()),
    ran.map(() => 0),
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /3 pages, 1 image and \.vitepress\/sidebar\.json written for vitepress/);
  assert.equal(read(dir, 'site/index.md'), '---\ntitle: "Home"\ndescription: "Start here"\n---\n::: v-pre\n\nRead [Setup](/Guide/setup)\n\n:::\n');
  assert.equal(
    read(dir, 'site/Guide/setup.md'),
    '---\ntitle: "Setup"\n---\n:::: v-pre\n\n' +
      '::: warning Back up\n\nSave first.\n\n:::\n\n' +
      '::: code-group\n\n```sh [npm]\nnpm i {{ x }}\n```\n\n```sh [pnpm]\npnpm add x\n```\n\n:::\n\n' +
      '**Mac**\n\nOpen Terminal.\n\n' +
      '[High tides](/Guide/tides#high-water)\n\n![A map](/Guide/img/map.png)\n\n::::\n',
  );
  // { } stay text inside ::: v-pre, and < is the writer's \<, so neither is read as Vue or HTML.
  assert.equal(read(dir, 'site/Guide/tides.md'), '---\ntitle: "Tides"\n---\n::: v-pre\n\n## High water\n\nUse {{ name }} when 1 < 2 and \\<Card> > 0.\n\n[Home](/)\n\n:::\n');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'site/public/Guide/img/map.png')), png);
  // The sidebar nested by folder, in the folder's file-name order (Guide/ sorts before index.json).
  assert.deepEqual(JSON.parse(read(dir, 'site/.vitepress/sidebar.json')), [
    { text: 'Guide', items: [{ text: 'Setup', link: '/Guide/setup' }, { text: 'Tides', link: '/Guide/tides' }] },
    { text: 'Home', link: '/' },
  ]);
  assert.equal(fs.existsSync(path.join(dir, 'site/.vitepress/config.mjs')), false);

  // A second run into a fresh folder gives the same bytes, file for file.
  assert.equal(again.status, 0, again.stderr);
  const files = (root) => fs.readdirSync(path.join(dir, root), { recursive: true }).filter((f) => fs.statSync(path.join(dir, root, f)).isFile()).sort();
  assert.deepEqual(files('site2'), files('site'));
  for (const f of files('site')) assert.deepEqual(fs.readFileSync(path.join(dir, 'site2', f)), fs.readFileSync(path.join(dir, 'site', f)), f);
});

test('--to vitepress: a nested callout takes more colons than the one inside, and its title is escaped', async () => {
  const dir = folder({
    'src/index.json': { blocks: [{ type: 'callout', tone: 'danger', title: 'Not <b>{{ this }}</b>', content: [t('Outer.')], slots: { body: [{ type: 'callout', tone: 'tip', content: [t('Inner.')] }] } }] },
  });
  const r = await run(['publish', 'src', '--to', 'vitepress', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(dir, 'site/index.md'), '---\ntitle: "index"\n---\n::::: v-pre\n\n:::: danger Not \\<b>{{ this }}\\</b>\n\nOuter.\n\n::: tip\n\nInner.\n\n:::\n\n::::\n\n:::::\n');
});

test('--to vitepress: an image through ../ or a symlink out of the folder is refused, not copied', async () => {
  const dir = folder({
    'secret.png': png,
    'src/index.json': { blocks: [{ type: 'image', src: '../secret.png', alt: 'Up' }, { type: 'image', src: './link.png', alt: 'Link' }] },
  });
  fs.symlinkSync(path.join(dir, 'secret.png'), path.join(dir, 'src/link.png'));
  const r = await run(['publish', 'src', '--to', 'vitepress', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image "?\.\.\/secret\.png"? at .* is not a file in the folder; not copied/);
  assert.match(r.stderr, /image "?\.\/link\.png"? at .* is not a file in the folder; not copied/);
  assert.equal(fs.existsSync(path.join(dir, 'site/public')), false);
  assert.match(r.stderr, /1 page, 0 images and \.vitepress\/sidebar\.json written for vitepress/);
});
