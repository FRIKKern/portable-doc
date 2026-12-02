// SPDX-License-Identifier: Apache-2.0
// portable-doc render --format slides: one offline HTML deck, a slide per top-level section, the key
// script allowed by its hash alone, a slide per printed page, and a notice for a slide too long to fit.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SLIDE_WORDS } from './slides.js';

const bin = fileURLToPath(new URL('./bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (text) => ({ type: 'paragraph', text });
// Synthetic: an intro paragraph, then three h2 sections, the second holding an h3.
const DOC = {
  title: 'Harbour talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [
    para('Welcome aboard.'),
    { type: 'heading', level: 2, text: 'Tides' },
    para('They turn twice a day.'),
    { type: 'heading', level: 2, text: 'Moorings' },
    para('Tie up at the north quay.'),
    { type: 'heading', level: 3, text: 'Fees' },
    para('Paid at the office.'),
    { type: 'heading', level: 2, text: 'Questions' },
    para('Ask the harbour master.'),
  ],
};

function render(doc, ...args) {
  const file = path.join(tmp, `talk-${crypto.randomUUID()}.json`);
  fs.writeFileSync(file, JSON.stringify(doc));
  return spawnSync(process.execPath, [bin, 'render', file, '--format', 'slides', ...args], { encoding: 'utf8' });
}
const slideCount = (html) => html.split('<section class="slide">').length - 1;

test('an intro and three h2 sections give four slides, the title slide under the doc title, lang and dir from meta', () => {
  const out = path.join(tmp, 'talk.html');
  const r = render(DOC, '-o', out);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const html = fs.readFileSync(out, 'utf8');
  assert.equal(slideCount(html), 4);
  const slides = html.split('<section class="slide">').slice(1);
  assert.match(slides[0], /<h1>Harbour talk<\/h1>.*Welcome aboard\./s);
  assert.match(slides[2], /Moorings.*Fees.*Paid at the office\./s, 'an h3 stays on its slide');
  assert.doesNotMatch(slides[2], /Questions/);
  assert.match(html, /<html lang="nb" dir="ltr">/);
  assert.match(html, /<title>Harbour talk<\/title>/);
  assert.match(html, /bp-paper-surface/);
  assert.doesNotMatch(html, /<link\b|<script\s+src=/, 'nothing fetched');
});

test('the Content-Security-Policy allows the one inline script by its hash, and print gives a slide per page', () => {
  const r = render(DOC);
  assert.equal(r.status, 0, r.stderr);
  const policy = r.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  const scripts = [...r.stdout.matchAll(/<script>([^]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.match(policy, new RegExp(`script-src 'sha256-${hash.replace(/[+/]/g, '\\$&')}';`));
  assert.match(policy, /default-src 'none'/);
  for (const key of ['ArrowRight', 'PageDown', 'Home', 'End', "' '", 'location.hash']) assert.ok(scripts[0].includes(key), key);
  assert.match(r.stdout, /@media print\{[^]*\.slide\{[^}]*break-after:page/);
});

test('--heading-level 3 starts a slide at each h3 too; a bad level or another format is a usage error', () => {
  assert.equal(slideCount(render(DOC, '--heading-level', '3').stdout), 5);
  assert.equal(slideCount(render(DOC, '--heading-level', '1').stdout), 1, 'no h1: all one title slide');
  assert.equal(render(DOC, '--heading-level', '7').status, 2);
  const file = path.join(tmp, 'plain.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const other = spawnSync(process.execPath, [bin, 'render', file, '--format', 'html', '--heading-level', '2'], { encoding: 'utf8' });
  assert.equal(other.status, 2);
  assert.match(other.stderr, /--heading-level is for --format slides/);
});

test('a slide over the word limit is kept whole and named on stderr by its word count', () => {
  const long = Array.from({ length: SLIDE_WORDS + 30 }, (_, i) => `word${i}`).join(' ');
  const doc = { ...DOC, blocks: [...DOC.blocks, { type: 'heading', level: 2, text: 'Rules' }, para(long)] };
  const r = render(doc);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(slideCount(r.stdout), 5);
  assert.ok(r.stdout.includes(`word${SLIDE_WORDS + 29}`), 'not cut');
  const lines = r.stderr.trim().split('\n');
  assert.equal(lines.length, 1, r.stderr);
  assert.match(lines[0], new RegExp(`slide 5 "Rules" has ${SLIDE_WORDS + 31} words`));
});
