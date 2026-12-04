// SPDX-License-Identifier: Apache-2.0
// An image's darkSrc, the picture a dark page shows: a <picture> in HTML, GitHub's two-image form in its
// Markdown and src alone elsewhere; listed, checked, bundled and refused like src; a fixed --theme picks one.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fromMarkdown, toEmailHtml, toMarkdown, toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { settleDarkImages } from './dark-images.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-dark-images-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const IMAGE = Object.freeze({ type: 'image', src: './img/chart.png', darkSrc: './img/chart-dark.png', alt: 'Load by hour' });
let n = 0;
/** A doc of `blocks` in a folder of its own, with the files named in `files` beside it. */
function docIn(blocks, files = []) {
  const dir = path.join(tmp, `d${++n}`);
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(dir, f), 'picture');
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify({ title: 'Load', blocks }));
  return file;
}
// A fence holds no image block, so the address sits on a paragraph's text: a fence is spliced only when each one is safe.
const fenced = (darkSrc) => `\`\`\`portabledoc\n${JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', value: 'Load', darkSrc }] }])}\n\`\`\``;

test('the image block validates with darkSrc', () => {
  assert.equal(validate({ title: 'Load', blocks: [IMAGE] }).ok, true);
});

test('HTML writes a <picture>: the dark source under prefers-color-scheme: dark, then the img with src', async () => {
  const r = await call(['render', docIn([IMAGE]), '--format', 'html']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<picture><source srcset="\.\/img\/chart-dark\.png" media="\(prefers-color-scheme: dark\)"><img src="\.\/img\/chart\.png" alt="Load by hour"[^>]*><\/picture>/);
  // A space or comma in the address would split srcset into candidates: escaped.
  const spaced = await call(['render', docIn([{ ...IMAGE, darkSrc: './img/chart dark,2x.png' }]), '--format', 'html']);
  const srcset = /srcset="([^"]*)"/.exec(spaced.stdout)?.[1];
  assert.ok(srcset && !/[\s,]/.test(srcset), srcset);
});

test('an unsafe darkSrc is refused as src is: no <picture>, the plain img, and a fence holding one stays code', async () => {
  for (const darkSrc of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', '//evil.example/x.png', 'data:image/svg+xml,<svg onload=alert(1)>']) {
    const r = await call(['render', docIn([{ ...IMAGE, darkSrc }]), '--format', 'html', '--force']);
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /<picture|<source|javascript|evil\.example|onload/i, darkSrc);
    assert.match(r.stdout, /<img src="\.\/img\/chart\.png"/);
    assert.deepEqual(fromMarkdown(fenced(darkSrc)).map((b) => b.type), ['code'], darkSrc);
    assert.equal(toMarkdown([{ ...IMAGE, darkSrc }], { callouts: 'github' }), '![Load by hour](./img/chart.png)\n');
  }
  assert.deepEqual(fromMarkdown(fenced(IMAGE.darkSrc)).map((b) => b.type), ['paragraph']);
});

test('GitHub Markdown writes the two suffixed images; other Markdown, email and text write src only', () => {
  assert.equal(toMarkdown([IMAGE], { callouts: 'github' }), '![Load by hour](./img/chart.png#gh-light-mode-only)![Load by hour](./img/chart-dark.png#gh-dark-mode-only)\n');
  assert.equal(toMarkdown([IMAGE]), '![Load by hour](./img/chart.png)\n');
  assert.equal(toMarkdown([IMAGE], { callouts: 'mkdocs' }), '![Load by hour](./img/chart.png)\n');
  // Email shows only a full address, so the pair is on the web here.
  const web = { ...IMAGE, src: 'https://example.com/chart.png', darkSrc: 'https://example.com/chart-dark.png' };
  for (const out of [toEmailHtml([web]), toPlainText([web]), toPlainText([IMAGE])]) {
    assert.ok(out.includes('chart.png'), out);
    assert.ok(!out.includes('chart-dark'), out);
  }
});

test('a fixed --theme picks one: dark shows darkSrc as the img, light and print show src', async () => {
  const file = docIn([IMAGE]);
  const dark = await call(['render', file, '--format', 'html', '--standalone', '--theme', 'dark']);
  assert.equal(dark.status, 0, dark.stderr);
  assert.match(dark.stdout, /<img src="\.\/img\/chart-dark\.png"/);
  // The page's social image (og:image) stays the src; the picture shown is the dark one.
  assert.doesNotMatch(dark.stdout, /<picture|<img src="\.\/img\/chart\.png"/);
  for (const theme of ['light', 'print']) {
    const r = await call(['render', file, '--format', 'html', '--standalone', '--theme', theme]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /<img src="\.\/img\/chart\.png"/);
    assert.doesNotMatch(r.stdout, /<picture|chart-dark/, theme);
  }
  const auto = await call(['render', file, '--format', 'html', '--standalone', '--theme', 'auto']);
  assert.match(auto.stdout, /<picture><source srcset="\.\/img\/chart-dark\.png"/);
});

test('settleDarkImages changes the blocks for the render only: its undo puts each image back', () => {
  const blocks = [{ type: 'figure', child: { ...IMAGE }, caption: 'Load' }, { ...IMAGE, src: undefined }];
  delete blocks[1].src;
  const before = JSON.stringify(blocks);
  const undo = settleDarkImages(blocks, 'dark');
  assert.deepEqual([blocks[0].child, blocks[1]], [{ type: 'image', src: './img/chart-dark.png', alt: 'Load by hour' }, { type: 'image', src: './img/chart-dark.png', alt: 'Load by hour' }]);
  undo();
  assert.deepEqual(JSON.parse(JSON.stringify(blocks)), JSON.parse(before));
  settleDarkImages(blocks, 'auto');
  assert.equal(blocks[0].child.darkSrc, './img/chart-dark.png');
});

test('images lists darkSrc as a row of its own, and --check names a missing darkSrc file', async () => {
  const file = docIn([IMAGE], ['img/chart.png']);
  const list = await call(['images', file, '--json']);
  assert.deepEqual(JSON.parse(list.stdout).map((r) => [r.path, r.src]), [['/blocks/0', './img/chart.png'], ['/blocks/0/darkSrc', './img/chart-dark.png']]);
  const missing = await call(['images', file, '--check']);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /missing \.\/img\/chart-dark\.png at \/blocks\/0\/darkSrc/);
  assert.match(missing.stdout, /2 local images checked, 1 missing/);
  fs.writeFileSync(path.join(path.dirname(file), 'img', 'chart-dark.png'), 'picture');
  assert.equal((await call(['images', file, '--check'])).status, 0);
});

test('check names a missing darkSrc file as it names a missing src, and bundle packs the darkSrc file', async () => {
  const file = docIn([IMAGE], ['img/chart.png']);
  const r = await call(['check', file]);
  assert.match(r.stdout + r.stderr, /chart-dark\.png/);
  fs.writeFileSync(path.join(path.dirname(file), 'img', 'chart-dark.png'), 'picture');
  const ok = await call(['check', file]);
  assert.doesNotMatch(ok.stdout + ok.stderr, /chart-dark\.png/);
  const zip = path.join(tmp, `bundle${n}.pdoc.zip`);
  const b = await call(['bundle', file, '-o', zip]);
  assert.equal(b.status, 0, b.stderr);
  const bytes = fs.readFileSync(zip).toString('latin1');
  assert.ok(bytes.includes('img/chart-dark.png') && bytes.includes('img/chart.png'));
});

test("an image's own darkSrc is no link: lint flags no link words for it", () => {
  const rules = lint([{ ...IMAGE, alt: '' }]).map((p) => p.rule);
  assert.ok(!rules.includes('link-words'), rules.join(', '));
});
