// SPDX-License-Identifier: Apache-2.0
// Responsive images: render --format html --standalone writes srcset for a local image with @2x or -<N>w variants
// beside it (sizes from the text column for widths), src and width staying the original's; a web image is untouched.
// images --unused does not list the variants of a used image, and bundle packs them with it.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { variantOf } from './image-variants.js';
import { SIZES, addSrcset } from './render-srcset.js';
import { main } from './index.js';
import { unzip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-srcset-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const DOC = {
  title: 'Harbour guide',
  blocks: [
    { type: 'image', src: 'shot.png', alt: 'Quay screenshot', width: 600, height: 400 },
    { type: 'image', src: './img/chart.png', alt: 'Tide chart', width: 1200, height: 600 },
    { type: 'image', src: 'https://example.com/far.png', alt: 'Far away' },
    { type: 'image', src: 'buoy.png', alt: 'Buoy' },
  ],
};
let n = 0;
/** A fresh folder with guide.json, its images and their variants; old.png is used by no doc. */
function site() {
  const dir = path.join(tmp, `site-${n++}`);
  for (const name of ['shot.png', 'shot@2x.png', 'img/chart.png', 'img/chart-400w.png', 'img/chart-800w.png', 'buoy.png', 'old.png', 'old@2x.png']) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), `bytes of ${name}`);
  }
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(DOC));
  return { dir, guide: path.join(dir, 'guide.json') };
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const tagOf = (html, alt) => html.match(new RegExp(`<img [^>]*alt="${alt}"[^>]*>`))[0];

test('render --standalone: density variants as 1x/2x, width variants with sizes, a web image and one with no variants untouched', () => {
  const { guide } = site();
  const r = spawnSync(process.execPath, [bin, 'render', guide, '--format', 'html', '--standalone'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const shot = tagOf(r.stdout, 'Quay screenshot');
  assert.match(shot, / srcset="\.\/shot\.png 1x, \.\/shot@2x\.png 2x"/);
  assert.match(shot, /<img src="\.\/shot\.png"/, 'src stays the fallback');
  assert.match(shot, / width="600" height="400"/, 'the size stays the original');
  assert.doesNotMatch(shot, / sizes=/);
  const chart = tagOf(r.stdout, 'Tide chart');
  assert.ok(chart.includes(` srcset="./img/chart-400w.png 400w, ./img/chart-800w.png 800w, ./img/chart.png 1200w" sizes="${SIZES}"`), chart);
  assert.doesNotMatch(tagOf(r.stdout, 'Far away'), /srcset/);
  assert.doesNotMatch(tagOf(r.stdout, 'Buoy'), /srcset/);
  const plain = spawnSync(process.execPath, [bin, 'render', guide, '--format', 'html'], { encoding: 'utf8' });
  assert.doesNotMatch(plain.stdout, /srcset/, 'only the standalone page');
});

test('addSrcset reads only beside the doc: a web, root or outside address and a missing folder get none', () => {
  const { dir } = site();
  const img = (src) => `<img src="${src}" alt="A" data-bp-lightboxable="true">`;
  assert.equal(addSrcset(img('./shot.png'), dir).count, 1);
  for (const src of ['https://example.com/shot.png', '/shot.png', '../shot.png', './shot.png?v=2', './shot.png#x']) assert.equal(addSrcset(img(src), dir).count, 0, src);
  assert.equal(addSrcset(img('./shot.png'), path.join(dir, 'gone')).count, 0);
  assert.deepEqual(['a@2x.png', 'a@3x.jpg', 'a-b-800w.png', 'a@4x.png', 'a-0w.png', 'a.png'].map(variantOf), ['a.png', 'a.jpg', 'a-b.png', null, null, null]);
});

test('images --unused does not list a used image\'s variants; one of an unused image is listed', async () => {
  const { dir } = site();
  const r = await call(['images', dir, '--unused', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((row) => path.relative(dir, row.file)).sort(), ['old.png', 'old@2x.png']);
});

test('bundle packs each image with its variants', async () => {
  const { dir, guide } = site();
  const out = path.join(dir, 'guide.pdoc.zip');
  const r = await call(['bundle', guide, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const names = unzip(fs.readFileSync(out)).map((e) => e.name);
  assert.deepEqual(names, ['buoy.png', 'doc.json', 'img/chart-400w.png', 'img/chart-800w.png', 'img/chart.png', 'manifest.json', 'shot.png', 'shot@2x.png']);
});
