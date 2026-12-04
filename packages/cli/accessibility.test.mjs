// SPDX-License-Identifier: Apache-2.0
// portable-doc accessibility: scores each doc from lint's accessibility rules, meta.lang, its top heading and
// captioned images, lowest first, with the findings by kind and the fixes that raise it most. Synthetic docs.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { WEIGHTS, accessibilityOf, isLanguageTag, usage } from './commands/accessibility.js';
import { main } from './index.js';

const t = (value) => ({ type: 'text', value });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (...parts) => ({ type: 'paragraph', content: parts.map((x) => (typeof x === 'string' ? t(x) : x)) });
const CLEAN = { title: 'Tides', meta: { lang: 'en' }, blocks: [h(1, 'Tides'), p('High water is near noon. See ', { type: 'link', href: './pier.json', children: [t('the pier guide')] }, '.'), { type: 'image', src: './tide.png', alt: 'A tide chart for May' }] };
// Two images with no alt, h1 then h3, a "click here" link and no meta.lang.
const POOR = { title: 'Pier', blocks: [h(1, 'Pier'), h(3, 'Moorings'), p('For rates ', { type: 'link', href: 'https://example.com/rates', children: [t('click here')] }, '.'), { type: 'image', src: './a.png' }, { type: 'image', src: './b.png' }] };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'accessibility-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const dir = path.join(tmp, 'docs');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'pier.json'), JSON.stringify(POOR));
fs.writeFileSync(path.join(dir, 'tides.json'), JSON.stringify(CLEAN));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('a doc missing alt text, with a heading jump, a vague link and no language scores lower, by kind and count', async () => {
  const r = await call(['accessibility', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => [path.basename(x.doc), x.score]), [['pier.json', 100 - 2 * 10 - 5 - 5 - 10], ['tides.json', 100]]);
  const [poor, clean] = rows;
  assert.deepEqual(poor.findings.map((f) => [f.kind, f.count, f.points]), [['image-alt', 2, 20], ['lang', 1, 10], ['heading-jump', 1, 5], ['link-vague', 1, 5]]);
  assert.deepEqual(poor.findings[0].problems.map((x) => x.path), ['/blocks/3', '/blocks/4']);
  assert.deepEqual(poor.top.map((x) => [x.kind, x.gain]), [['image-alt', 20], ['lang', 10], ['heading-jump', 5]]);
  assert.match(poor.top[0].fix, /alt text/);
  assert.deepEqual([clean.findings, clean.top], [[], []]);
  const text = await call(['accessibility', dir]);
  assert.match(text.stdout, /^60 {2}.*pier\.json\n {2}image-alt 2 \(-20\)\n/);
  assert.match(text.stdout, /fix 1: give each image alt text that says what it shows \(\+20\)/);
});

test('--min exits 1 when a doc scores below it, 0 when none does', async () => {
  assert.equal((await call(['accessibility', dir, '--min', '90'])).status, 1);
  assert.equal((await call(['accessibility', dir, '--min', '60'])).status, 0);
  assert.equal((await call(['accessibility', dir, '--min', '101'])).status, 2);
});

test('the help gives each kind with the points it takes, as the score counts them', () => {
  for (const [kind, points] of Object.entries(WEIGHTS)) assert.match(usage, new RegExp(`\\b${kind} ${points}\\b`), kind);
  const many = { meta: { lang: 'en' }, blocks: [h(1, 'A'), ...Array.from({ length: 12 }, (_, i) => ({ type: 'image', src: `./${i}.png` }))] };
  assert.equal(accessibilityOf(many).score, 0, 'the score stops at 0');
});

test('language, top heading and captioned images are the doc\'s own checks', () => {
  for (const tag of ['en', 'nb-NO', 'zh-Hant-TW']) assert.ok(isLanguageTag(tag), tag);
  for (const tag of ['', 'en US', 'en_US', 'x', 'en--US', 42]) assert.ok(!isLanguageTag(tag), String(tag));
  const kinds = (doc) => accessibilityOf(doc).findings.map((f) => [f.kind, f.count]);
  assert.deepEqual(kinds({ meta: { lang: 'en_US' }, blocks: [h(1, 'A')] }), [['lang', 1]]);
  assert.deepEqual(kinds({ meta: { lang: 'en' }, blocks: [h(2, 'A')] }), [['top-heading', 1]]);
  assert.deepEqual(kinds({ meta: { lang: 'en' }, blocks: [h(1, 'A'), h(1, 'B')] }), [['top-heading', 1]]);
  const figure = { type: 'figure', caption: 'The pier at dawn', child: { type: 'image', src: './pier.png' } };
  assert.deepEqual(kinds({ meta: { lang: 'en' }, blocks: [h(1, 'A'), figure] }), [['caption-alt', 1]]);
});

test('report shows each doc\'s score in an Accessibility column', async () => {
  const json = JSON.parse((await call(['report', dir, '--json', '--no-config'])).stdout);
  assert.deepEqual(json.docs.map((d) => [path.basename(d.file), d.accessibility]), [['pier.json', 60], ['tides.json', 100]]);
  const page = (await call(['report', dir, '--no-config'])).stdout;
  assert.match(page, /<label for="by-accessibility">Accessibility<\/label>/);
  assert.match(page, /<span>Pier<\/span>(?:<span>[^<]*<\/span>){3}<span>60<\/span>/);
});
