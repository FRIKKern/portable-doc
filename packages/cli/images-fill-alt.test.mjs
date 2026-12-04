// SPDX-License-Identifier: Apache-2.0
// images --fill-alt and lint --fix's image-alt fix give an image with no alt its caption's words, a
// "Figure 2:" label off, and nothing else: a caption that is a file name, or no caption, leaves the
// image listed as still without alt, and an image with alt is left as it is.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { captionAlt } from './alt-caption.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-images-fill-alt-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const figure = (caption, image) => ({ type: 'figure', caption, child: { type: 'image', ...image } });
const doc = () => ({
  blocks: [
    figure('Figure 2: Build steps', { src: './build.png' }),
    figure('IMG_2034.png', { src: './IMG_2034.png' }),
    { type: 'image', src: './plain.png' },
    figure('Figure 4: The harbour', { src: './harbour.png', alt: 'Boats at dawn' }),
  ],
});
const write = (name, value) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
  return file;
};
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

test('a caption gives alt with its figure label off, and only when 3 to 150 characters of words are left', () => {
  assert.equal(captionAlt('Figure 2: Build steps'), 'Build steps');
  assert.equal(captionAlt('Fig. 3. The deploy pipeline'), 'The deploy pipeline');
  assert.equal(captionAlt('Map of the bay'), 'Map of the bay');
  for (const no of ['IMG_2034.png', './img/hero.png', 'Figure 1: ok', '', 'x'.repeat(151), undefined]) assert.equal(captionAlt(no), null, String(no));
});

test('images --fill-alt fills the captioned image, lists the file-name caption and the uncaptioned one, and leaves alt as it is', async () => {
  const file = write('guide.json', doc());
  const r = await call(['images', file, '--fill-alt']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    `${file}: alt set at /blocks/0/child: Build steps`,
    `${file}: no alt at /blocks/1/child: ./IMG_2034.png`,
    `${file}: no alt at /blocks/2: ./plain.png`,
    '1 alt text set from captions; 2 images still without alt',
    '',
  ].join('\n'));
  const after = read(file).blocks;
  assert.equal(after[0].child.alt, 'Build steps');
  assert.equal(after[1].child.alt, undefined);
  assert.equal(after[2].alt, undefined);
  assert.equal(after[3].child.alt, 'Boats at dawn');
  const again = await call(['images', file, '--fill-alt']);
  assert.match(again.stdout, /^0 alt texts set from captions; 2 images still without alt$/m);
});

test('images --fill-alt --json gives filled and missing', async () => {
  const file = write('json.json', doc());
  const r = await call(['images', file, '--fill-alt', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), {
    filled: [{ file, path: '/blocks/0/child', alt: 'Build steps' }],
    missing: [
      { file, path: '/blocks/1/child', src: './IMG_2034.png' },
      { file, path: '/blocks/2', src: './plain.png' },
    ],
  });
});

test('images --fill-alt needs files and stands alone', async () => {
  assert.equal((await call(['images', '--fill-alt'])).status, 2);
  assert.equal((await call(['images', write('both.json', doc()), '--fill-alt', '--fix'])).status, 2);
});

test('lint --fix fills the captioned image from its figure and leaves the others to image-alt', async () => {
  const file = write('lint.json', doc());
  const r = await call(['lint', file, '--fix', '--write', '--no-config']);
  assert.match(r.stderr, /fixed image-alt at \/blocks\/0\/child: no alt -> Build steps/);
  const after = read(file).blocks;
  assert.equal(after[0].child.alt, 'Build steps');
  assert.equal(after[1].child.alt, undefined);
  const left = await call(['lint', file, '--json', '--no-config', '--only', 'image-alt']);
  assert.deepEqual(JSON.parse(left.stdout).map((p) => p.path), ['/blocks/1/child', '/blocks/2']);
});
